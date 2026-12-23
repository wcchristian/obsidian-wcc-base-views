import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule } from './helpers.mjs';

const notices = [];
const contentStart = (text) => /^---\n[\s\S]*?\n---\n?/.exec(text)?.[0].length ?? 0;
const { insertTemplateBody } = await loadModule('src/shared/template-body.ts', {
  getFrontMatterInfo: (text) => ({ contentStart: contentStart(text) }),
  moment: () => ({ format: (format) => `<${format}>` }),
  Notice: class {
    constructor(text) {
      notices.push(text);
    }
  },
});
function setup(template, note, path = 'Templates/Task.md') {
  const files = { 'Templates/Task.md': template, 'Tasks/New.md': note };
  const view = {
    queryController: { newItemMenu: { query: { newItemTemplate: path } } },
    app: {
      vault: {
        getFileByPath: (name) => (name in files ? { path: name } : null),
        cachedRead: async (file) => files[file.path],
        process: async (file, fn) => (files[file.path] = fn(files[file.path])),
      },
    },
  };
  return { view, files, note: { path: 'Tasks/New.md', basename: 'New $& note' } };
}

test('template text is added after the properties with its variables filled in', async () => {
  const { view, files, note } = setup(
    '---\na: 1\n---\n# {{title}}\n{{date}} {{time:HH}} {{other}}\n',
    '---\na: 1\n---\n',
  );
  await insertTemplateBody(view, note);
  assert.equal(
    files['Tasks/New.md'],
    '---\na: 1\n---\n# New $& note\n<YYYY-MM-DD> <HH> {{other}}\n',
  );
});

test('existing text is never replaced or repeated', async () => {
  const { view, files, note } = setup('Body', '---\na: 1\n---\nWritten by another plugin');
  await insertTemplateBody(view, note);
  assert.equal(files['Tasks/New.md'], '---\na: 1\n---\nWritten by another plugin');
});

test('missing templates and unfamiliar Obsidian internals leave the note alone', async () => {
  const missing = setup('Body', '', 'Templates/Gone.md');
  await insertTemplateBody(missing.view, missing.note);
  assert.equal(missing.files['Tasks/New.md'], '');
  const changed = setup('Body', '');
  delete changed.view.queryController;
  await insertTemplateBody(changed.view, changed.note);
  assert.equal(changed.files['Tasks/New.md'], '');
  assert.deepEqual(notices, []);
});
