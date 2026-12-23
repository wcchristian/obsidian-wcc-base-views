import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.WCC_PLAYWRIGHT_MODULE || 'playwright');
const reference = await readFile('tests/browser/drag.browser.test.mjs', 'utf8');
const mock = reference.match(/const mock = `([\s\S]*?)`;/)[1];
const polyfill = reference.match(/const polyfill = `([\s\S]*?)`;/)[1];
const fixture = `
import {BaseKanbanView} from './src/views/kanban/view';
import {BaseListView} from './src/views/list/view';
import {BaseTableView} from './src/views/table/view';
import {BaseTimelineView} from './src/views/timeline/view';
import {TFile, StringValue, NullValue} from 'obsidian';
const views={kanban:BaseKanbanView,list:BaseListView,table:BaseTableView,timeline:BaseTimelineView};
const link='[[Dev/Projects/site]]';
const file=Object.assign(new TFile('Tasks/Task.md'),{path:'Tasks/Task.md',basename:'Task',extension:'md',stat:{mtime:0}});
const props={project:link,area:'[[Areas/Home|House]]',date:'2026-10-13'};
const entry={file,getValue:p=>{const v=props[p.replace('note.','')];return v?new StringValue(v):new NullValue();}};
window.opened=[];
const app={metadataCache:{getFileCache:()=>({frontmatter:props})},fileManager:{async processFrontMatter(){}},workspace:{getLeaf:()=>({openFile(){}}),trigger(){},async openLinkText(...a){window.opened.push(a.slice(0,2));}},vault:{getAbstractFileByPath:()=>null,getMarkdownFiles:()=>[],getFiles:()=>[]}};
window.setup=(kind,collapsed)=>{window.opened.length=0;window.view?.onunload();document.querySelector('#fixture').empty();
const values={status_type:'none',groupBy:{property:'project'},subgroupProperty:'area',dateProperty:'date',collapsedColumns:collapsed?[link]:[]};window.values=values;
const v=new views[kind]({app},document.querySelector('#fixture'),{settings:{localOrder:{}},saveSettings(){}});window.view=v;
v.config={get:k=>values[k],set:(k,x)=>{values[k]=x;},getOrder:()=>['file.name'],getDisplayName:p=>p};
v.data={groupedData:[{key:new StringValue(link),hasKey:()=>true,entries:[entry]}]};v.onDataUpdated();};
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
    `<html><head><style>:root{--background-primary:#202020;--background-secondary:#262626;--background-modifier-border:#363636;--text-normal:#e5e5e5;--text-muted:#999;--interactive-accent:#9a78ed;}body{background:#202020;color:#e5e5e5;font-family:system-ui;}a{color:#9a78ed;}#fixture{height:560px;} ${css}</style></head><body><div id="fixture"></div><script>${polyfill}</script><script>${bundled.outputFiles[0].text}</script></body></html>`,
  );
  const headings = [
    ['list', '.wcc-list-group-label', 'site'],
    ['table', '.wcc-table-group-row', 'site'],
    ['timeline', '.wcc-timeline-swimlane-label', 'site'],
    ['kanban', '.wcc-kanban-col-title', 'site'],
    ['kanban', '.wcc-kanban-section-title', 'House'],
  ];
  for (const [kind, selector, text] of headings) {
    await page.evaluate((kind) => window.setup(kind), kind);
    const heading = page.locator(selector).first();
    assert.ok(!(await heading.textContent()).includes('[['), `${kind} hides brackets`);
    const link = heading.locator('a.internal-link');
    assert.equal(await link.textContent(), text);
    if (process.env.WCC_SCREENSHOT)
      await page.screenshot({ path: `${process.env.WCC_SCREENSHOT}-${kind}.png` });
    await link.click();
    const target = text === 'House' ? 'Areas/Home' : 'Dev/Projects/site';
    assert.deepEqual(await page.evaluate(() => window.opened), [[target, 'Tasks/Task.md']]);
    assert.equal(
      await page.evaluate(() => document.querySelector('#fixture [aria-label*="[["]')),
      null,
      `${kind} labels are readable`,
    );
  }
  await page.evaluate(() => window.setup('kanban', true));
  assert.equal(await page.locator('.wcc-kanban-col-title').textContent(), 'site · 1');
  assert.deepEqual(errors, []);
  console.log('Group heading links passed in Kanban, List, Table, and Timeline.');
} finally {
  await browser.close();
}
