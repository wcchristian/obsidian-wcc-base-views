import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule } from './helpers.mjs';

const { tokenAt, rankSuggestions, propertyValues, linkSuggestions } = await loadModule(
  'src/shared/property-suggest.ts',
  { parseFrontMatterAliases: (fm) => fm?.aliases ?? null },
);
const labels = (items) => items.map((item) => item.label);
const file = (path, frontmatter, mtime = 0) => {
  const name = path.split('/').pop();
  const [basename, extension] = name.split('.');
  const parent = { path: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '/' };
  return { path, name, basename, extension, parent, frontmatter, stat: { mtime } };
};
const app = (files) => ({
  vault: {
    getMarkdownFiles: () => files.filter((f) => f.extension === 'md'),
    getFiles: () => files,
  },
  metadataCache: {
    getFileCache: (f) => ({ frontmatter: f.frontmatter }),
    fileToLinktext: (f) => (f.extension === 'md' ? f.basename : f.name),
  },
});

test('link tokens are found before the caret and absorb existing closing brackets', () => {
  assert.deepEqual(tokenAt('See [[Pro', 9, false), {
    kind: 'link',
    start: 4,
    end: 9,
    query: 'Pro',
  });
  assert.deepEqual(tokenAt('[[Pro]] x', 5, false), {
    kind: 'link',
    start: 0,
    end: 7,
    query: 'Pro',
  });
  assert.equal(tokenAt('[[Project]]', 11, false).kind, 'value');
  assert.equal(tokenAt('[[Project|al', 12, false).kind, 'value');
});

test('list tokens cover only the line holding the caret', () => {
  assert.deepEqual(tokenAt('one\ntwo\nthree', 5, true), {
    kind: 'value',
    start: 4,
    end: 7,
    query: 'two',
  });
  assert.deepEqual(tokenAt('one\n', 4, true), { kind: 'value', start: 4, end: 4, query: '' });
  assert.equal(tokenAt('', 0, true).start, 0);
});

test('better matches rank first and unmatched values are omitted', () => {
  const items = ['not done', 'done later', 'done', 'backlog'].map((v) => ({ insert: v, label: v }));
  assert.deepEqual(labels(rankSuggestions(items, 'Done')), ['done', 'done later', 'not done']);
  assert.equal(rankSuggestions(items, '').length, 4);
  assert.deepEqual(rankSuggestions(items, 'zzz'), []);
});

test('property values come from the whole vault, with board columns first', () => {
  const files = [
    file('a.md', { status: 'review' }),
    file('b.md', { Status: ['backlog', 'review', 3, null] }),
    file('c.md', { other: 'ignored' }),
    file('d.md'),
  ];
  assert.deepEqual(labels(propertyValues(app(files), 'status', ['next_up', 'review'])), [
    'next_up',
    'review',
    'backlog',
  ]);
});

test('links include attachments and aliases, most recently changed first', () => {
  const files = [
    file('Notes/Old.md', { aliases: ['Ancient'] }, 1),
    file('photo.png', undefined, 2),
  ];
  assert.deepEqual(linkSuggestions(app(files), 'x.md'), [
    { insert: '[[photo.png]]', label: 'photo.png', note: undefined },
    { insert: '[[Old]]', label: 'Old', note: 'Notes' },
    { insert: '[[Old|Ancient]]', label: 'Ancient', note: 'Notes/Old.md' },
  ]);
});
