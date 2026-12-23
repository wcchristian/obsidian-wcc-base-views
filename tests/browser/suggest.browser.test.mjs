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
import {TFile, StringValue, ListValue, NullValue} from 'obsidian';
const file=(path,frontmatter)=>Object.assign(new TFile(path),{path,name:path.split('/').pop(),basename:path.split('/').pop().replace('.md',''),extension:'md',parent:{path:'Notes'},stat:{mtime:0},frontmatter});
const files=[file('Task.md',{status:'in_progress',related:['alpha','beta']}),file('Other.md',{status:'backlog',related:['gamma']}),file('Notes/Roadmap.md',{aliases:['Big Plan']})];
const values={status_type:'none',groupBy:{property:'status'},columnOrder:['backlog','next_up','in_progress']};
const config={get:k=>values[k],set:(k,v)=>{values[k]=v;},getOrder:()=>['file.name','note.status','note.related'],getDisplayName:p=>p.replace('note.','')};
const entry={file:files[0],getValue:p=>{const v=files[0].frontmatter[p.replace('note.','')];return v==null?new NullValue():Array.isArray(v)?new ListValue(v):new StringValue(v);}};
window.writes=[];
const app={metadataCache:{getFileCache:f=>({frontmatter:f.frontmatter}),fileToLinktext:f=>f.basename},fileManager:{async processFrontMatter(f,fn){const fm={};fn(fm);window.writes.push(fm);}},workspace:{getLeaf:()=>({openFile(){}}),trigger(){}},vault:{getAbstractFileByPath:()=>null,getMarkdownFiles:()=>files,getFiles:()=>files}};
window.redraw=()=>{window.view.data={groupedData:[{key:new StringValue('in_progress'),hasKey:()=>true,entries:[entry]}]};window.view.onDataUpdated();};
window.setup=()=>{window.writes.length=0;window.view?.onunload();document.querySelector('#fixture').empty();window.view=new BaseKanbanView({app},document.querySelector('#fixture'),{settings:{localOrder:{}},saveSettings(){}});window.view.config=config;window.redraw();};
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
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent(
    `<html><head><style>:root{--background-primary:#202020;--background-secondary:#262626;--background-modifier-border:#363636;--background-modifier-hover:#404040;--text-normal:#e5e5e5;--text-muted:#999;--interactive-accent:#9a78ed;--font-ui-smaller:12px;}body{background:#202020;color:#e5e5e5;font-family:system-ui;}#fixture{height:600px;}.suggestion-container{background:#262626;border:1px solid #444;border-radius:6px;overflow:hidden;}.suggestion{padding:6px;}.suggestion-item{padding:4px 8px;}.suggestion-item.is-selected{background:#404040;} ${css}</style></head><body><div id="fixture"></div><script>${polyfill}</script><script>${bundled.outputFiles[0].text}</script></body></html>`,
  );
  const popup = page.locator('.wcc-property-suggest');
  const rows = page.locator('.wcc-property-suggest-label');
  const input = page.locator('.wcc-kanban-prop-input');
  const writes = () => page.evaluate(() => window.writes);
  const open = async (name) => {
    await page.evaluate(() => window.setup());
    await page.locator(`[aria-label="Edit ${name}"]`).focus();
    await page.keyboard.press('Enter');
    await input.waitFor();
  };

  await open('status');
  assert.deepEqual(await rows.allTextContents(), ['backlog', 'next_up', 'in_progress']);
  if (process.env.WCC_SCREENSHOT) await page.screenshot({ path: process.env.WCC_SCREENSHOT });
  await page.keyboard.press('Enter');
  assert.deepEqual(await writes(), [{ status: 'in_progress' }], 'Enter keeps an untouched value');

  await open('status');
  await page.keyboard.type('next');
  await page.keyboard.press('Enter');
  assert.deepEqual(await writes(), [{ status: 'next_up' }]);
  assert.equal(await popup.count(), 0);

  await open('status');
  await rows.filter({ hasText: 'backlog' }).click();
  assert.deepEqual(await writes(), [{ status: 'backlog' }], 'a click saves exactly once');

  await open('status');
  await page.keyboard.type('back');
  await page.keyboard.press('Escape');
  assert.equal(await popup.count(), 0);
  assert.equal(await input.count(), 1, 'the first Escape closes only the list');
  await page.keyboard.press('Escape');
  assert.equal(await input.count(), 0);
  assert.deepEqual(await writes(), []);

  await open('status');
  await page.keyboard.type('back');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  assert.deepEqual(await writes(), [{ status: 'back' }], 'new values remain possible');

  await open('status');
  await page.keyboard.type('[[big');
  if (process.env.WCC_SCREENSHOT)
    await page.screenshot({ path: process.env.WCC_SCREENSHOT.replace('.png', '-link.png') });
  await page.keyboard.press('Enter');
  assert.equal(await input.inputValue(), '[[Roadmap|Big Plan]]');
  assert.deepEqual(await writes(), [], 'choosing a link keeps editing');
  await page.keyboard.press('Enter');
  assert.deepEqual(await writes(), [{ status: '[[Roadmap|Big Plan]]' }]);

  await open('related');
  assert.equal(await popup.count(), 0, 'a filled list line starts without suggestions');
  await page.keyboard.press('Enter');
  assert.deepEqual(await rows.allTextContents(), ['gamma'], 'existing entries are omitted');
  await page.keyboard.type('gam');
  await page.keyboard.press('Enter');
  assert.equal(await input.inputValue(), 'alpha\nbeta\ngamma');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[[road');
  await page.keyboard.press('Tab');
  assert.deepEqual(await writes(), []);
  await page.keyboard.press('Control+Enter');
  assert.deepEqual(await writes(), [{ related: ['alpha', 'beta', 'gamma', '[[Roadmap]]'] }]);

  await open('status');
  assert.equal(await popup.count(), 1);
  await page.evaluate(() => window.redraw());
  await popup.waitFor({ state: 'detached' });

  assert.deepEqual(errors, []);
  console.log('Property suggestions: values, links, lists, keys, clicks, and redraws passed.');
} finally {
  await browser.close();
}
