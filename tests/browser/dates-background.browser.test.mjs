import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.WCC_PLAYWRIGHT_MODULE || 'playwright');
const reference = await readFile('tests/browser/drag.browser.test.mjs', 'utf8');
const mock = reference.match(/const mock = `([\s\S]*?)`;/)[1];
const polyfill = reference.match(/const polyfill = `([\s\S]*?)`;/)[1];
const image =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="teal"/></svg>',
  );
const fixture = `
import {BaseKanbanView} from './src/views/kanban/view';
import {BaseListView} from './src/views/list/view';
import {BaseTableView} from './src/views/table/view';
import {BaseTimelineView} from './src/views/timeline/view';
import {BaseCalendarView} from './src/views/calendar/view';
import {TFile, StringValue, NullValue} from 'obsidian';
const views={kanban:BaseKanbanView,list:BaseListView,table:BaseTableView,timeline:BaseTimelineView,calendar:BaseCalendarView};
window.setup=(kind,extra,count=1)=>{window.view?.onunload();document.querySelector('#fixture').empty();
const props={date:'2026-10-13T09:30',end:'2026-10-14T17:00',area:'Home',status:'Open'};window.props=props;
const entries=Array.from({length:count},(_,i)=>{const file=Object.assign(new TFile('Task '+i+'.md'),{path:'Task '+i+'.md',basename:'Task '+i,extension:'md',stat:{mtime:0}});return {file,getValue:p=>{const v=props[p.replace('note.','')];return v?new StringValue(v):new NullValue();}};});
const app={metadataCache:{getFirstLinkpathDest:()=>null,getFileCache:()=>({frontmatter:props})},fileManager:{async processFrontMatter(f,fn){fn(props);}},workspace:{getLeaf:()=>({openFile(){}}),trigger(){}},vault:{getAbstractFileByPath:()=>null,getMarkdownFiles:()=>[],getFiles:()=>[]}};
const values={status_type:'none',dateProperty:'date',endDateProperty:'end',...extra};window.values=values;
const v=new views[kind]({app},document.querySelector('#fixture'),{settings:{localOrder:{}},saveSettings(){}});window.view=v;
v.config={get:k=>values[k],set:(k,x)=>{values[k]=x;},getOrder:()=>['file.name'],getDisplayName:p=>p};
v.data={groupedData:[{key:new StringValue('Open'),hasKey:()=>true,entries}]};
if(kind==='calendar')v.curDate=new Date(2026,9,13);v.onDataUpdated();};
`;
const bundled = await build({
  stdin: { contents: fixture, resolveDir: process.cwd() },
  bundle: true,
  format: 'iife',
  write: false,
  plugins: [
    {
      name: 'obsidian-mock',
      setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: mock, loader: 'js' }));
      },
    },
  ],
});
const css = await readFile('styles.css', 'utf8');
const browser = await chromium.launch({
  headless: true,
  ...(process.env.WCC_BROWSER_EXECUTABLE
    ? { executablePath: process.env.WCC_BROWSER_EXECUTABLE }
    : {}),
});
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent(
    `<html><head><style>:root{--background-primary:#202020;--background-secondary:#262626;--background-modifier-border:#363636;--text-normal:#e5e5e5;--text-muted:#999;--interactive-accent:#9a78ed;}body{background:#202020;color:#e5e5e5;font-family:system-ui;margin:0;}#fixture{height:560px;} ${css}</style></head><body><div id="fixture"></div><script>${polyfill}</script><script>${bundled.outputFiles[0].text}</script></body></html>`,
  );
  const setup = (...args) => page.evaluate((args) => window.setup(...args), args);

  // Timed dates appear, and moving them keeps the time.
  await setup('calendar', { viewMode: 'month' });
  assert.equal(await page.evaluate(() => window.view.events.length), 1);
  assert.equal(await page.locator('.wcc-calendar-dname').first().textContent(), 'Sun');
  await page.evaluate(() => window.view.moveEvent('Task 0.md', new Date(2026, 9, 20)));
  assert.deepEqual(await page.evaluate(() => [window.props.date, window.props.end]), [
    '2026-10-20T09:30',
    '2026-10-21T17:00',
  ]);
  await setup('timeline', { zoomLevel: 'week' });
  assert.ok((await page.locator('.wcc-timeline-bar').count()) > 0, 'timed notes get a bar');

  // The first day applies to headers, cells, and timeline columns, including after a change.
  for (const viewMode of ['month', 'week']) {
    await setup('calendar', { viewMode, firstDay: 'monday' });
    assert.match(await page.locator('.wcc-calendar-dname').first().textContent(), /^Mon/);
    assert.equal(await page.evaluate(() => window.view.weeks[0].days[0].date.getDay()), 1);
    const column = await page.evaluate(
      () => window.view.days.find((day) => day.dateKey === '2026-10-13').colIdx,
    );
    assert.equal(column, 1, `Tuesday is the second column in ${viewMode}`);
  }
  await setup('timeline', { zoomLevel: 'week' });
  assert.equal(await page.evaluate(() => window.view.cols[0].getDay()), 1);
  await page.evaluate(() => {
    window.values.firstDay = 'saturday';
    window.view.onDataUpdated();
  });
  assert.equal(await page.evaluate(() => window.view.cols[0].getDay()), 6);

  // Layout states that depend on stylesheet classes.
  const style = (selector, name) =>
    page
      .locator(selector)
      .first()
      .evaluate((el, name) => getComputedStyle(el)[name], name);
  await setup('calendar', { viewMode: 'agenda' });
  assert.equal(await style('.wcc-calendar-hrow', 'display'), 'none');
  await setup('calendar', { viewMode: 'month' });
  assert.equal(await style('.wcc-calendar-hrow', 'display'), 'grid');
  assert.equal(await style('.wcc-calendar-md-overlay', 'height'), '0px', 'empty weeks add no gap');
  assert.equal(await style('.wcc-calendar-evs', 'paddingTop'), '0px');
  await setup('calendar', { viewMode: 'month', maxPerDay: 1, endDateProperty: '' }, 4);
  await page.locator('.wcc-calendar-more').first().click();
  assert.equal(await style('.wcc-calendar-more-popover', 'position'), 'fixed');
  await setup('timeline', { zoomLevel: 'week', labelWidth: 260, groupBy: { property: 'status' } });
  assert.equal(await style('.wcc-timeline-corner', 'width'), '260px');
  assert.equal(
    await style('.wcc-timeline-swimlane-hdr', 'width'),
    await style('.wcc-timeline-content', 'width'),
  );

  // Backgrounds stay still while content scrolls, do not tile, and are not duplicated.
  for (const [kind, extra] of [
    ['list', {}],
    ['table', {}],
    ['kanban', { groupBy: { property: 'status' }, subgroupProperty: 'area' }],
  ]) {
    await setup(kind, { ...extra, bgImage: image, bgFit: 'contain' }, 60);
    await page.evaluate(() => window.view.onDataUpdated());
    const layer = page.locator('[class*="-bg-layer"]');
    assert.equal(await layer.count(), 1, `${kind} redraws one image`);
    const before = await layer.boundingBox();
    const scrolled = await page.evaluate(() => {
      window.view.wrap.scrollTop = 500;
      return window.view.wrap.scrollTop;
    });
    assert.ok(scrolled > 0, `${kind} scrolls`);
    assert.deepEqual(await layer.boundingBox(), before, `${kind} image stays still`);
    assert.equal(before.height, 560);
    assert.equal(await layer.evaluate((el) => getComputedStyle(el).backgroundRepeat), 'no-repeat');
    if (process.env.WCC_SCREENSHOT)
      await page.screenshot({ path: `${process.env.WCC_SCREENSHOT}-${kind}.png` });
    await page.evaluate(() => {
      window.values.bgImage = '';
      window.view.onDataUpdated();
    });
    assert.equal(await layer.count(), 0, `${kind} removes the image`);
  }
  assert.deepEqual(errors, []);
  console.log('Timed dates, first day of week, and fixed backgrounds passed.');
} finally {
  await browser.close();
}
