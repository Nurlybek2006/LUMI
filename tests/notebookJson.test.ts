import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { migrations } from '../src/database/migrations.ts';
import { insertImportedNotebook } from '../src/database/notebookImport.ts';
import { MAX_NOTEBOOK_BYTES, NotebookJsonError, packNotebookPage, parseNotebookJson, validateNotebookJson } from '../src/services/notebookJson.ts';
import type { EntryBlock } from '../src/types/models.ts';

const sample = readFileSync(new URL('../docs/notebook-example.json', import.meta.url), 'utf8');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=';

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const migration of migrations) db.exec(migration.sql);
  return {
    db,
    importDb: {
      async withExclusiveTransactionAsync(work: (txn: { runAsync: (sql: string, ...params: (string | number | null)[]) => Promise<unknown> }) => Promise<void>) {
        db.exec('BEGIN IMMEDIATE');
        try {
          await work({ runAsync: async (sql, ...params) => db.prepare(sql).run(...params) });
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
  };
}

test('editable example round-trips full ordered editor blocks, Unicode and theme into a separate notebook', async () => {
  const document = parseNotebookJson('\uFEFF' + sample);
  const { db, importDb } = database();
  try {
    const original = await insertImportedNotebook(importDb, document, new Map(), randomUUID);
    const raw = JSON.parse(sample);
    raw.notebook.id = original;
    const originalBlockIds: string[] = [];
    for (const [i, row] of db.prepare('SELECT id,blocks_json FROM notebook_pages WHERE notebook_id=? ORDER BY sort_order').all(original).entries()) {
      raw.notebook.pages[i].id = row.id;
      for (const [k, block] of (JSON.parse(String(row.blocks_json)) as EntryBlock[]).entries()) {
        raw.notebook.pages[i].blocks[k].id = block.id;
        originalBlockIds.push(block.id);
      }
    }
    const imported = await insertImportedNotebook(importDb, validateNotebookJson(raw), new Map(), randomUUID);
    assert.notEqual(imported, original);
    const books = db.prepare('SELECT title,theme_id,icon,sort_order FROM notebooks ORDER BY sort_order').all();
    assert.equal(books.length, 2);
    assert.equal(books[0]?.title, books[1]?.title);
    assert.equal(books[1]?.theme_id, 'warm');
    assert.equal(books[1]?.icon, 'code-2');
    assert.deepEqual(books.map(book => book.sort_order), [0, 1]);

    const rows = db.prepare('SELECT * FROM notebook_pages WHERE notebook_id=? ORDER BY sort_order').all(imported);
    assert.equal(rows.length, 2);
    const exported = rows.map((row, index) => {
      assert.notEqual(row.id, raw.notebook.pages[index].id);
      const blocks = JSON.parse(String(row.blocks_json)) as EntryBlock[];
      assert.ok(blocks.every(block => !originalBlockIds.includes(block.id)));
      return packNotebookPage({
        title: String(row.title), blocks, content: String(row.content),
        createdAt: String(row.created_at), updatedAt: String(row.updated_at),
      }, '\n\n', () => { throw Error('unexpected image'); });
    });
    for (const [index, page] of exported.entries()) {
      assert.equal(page.title, document.notebook.pages[index]?.title);
      assert.deepEqual(page.blocks, document.notebook.pages[index]?.blocks);
      assert.equal(page.content, undefined);
    }
    assert.match(exported[0]!.blocks[1]!.text!, /\*\*ЖИ\*\*.*_алғашқы жазба_.*Қазақша · Русский · English/su);
    assert.equal(exported[1]!.blocks[1]!.text, "function greet(name) {\n  return 'Сәлем, ' + name;\n}\n");
  } finally { db.close(); }
});

test('import stages image references in fresh journal and page rows and preserves scoped task and vocabulary data', async () => {
  const row = { type: 'image', imageId: 'image-1' };
  const data = validateNotebookJson({
    ...JSON.parse(sample), notebook: {
      title: 'Сынақ', type: 'vocabulary', themeId: 'midnight',
      pages: [{ title: 'Image', blocks: [row, row] }],
      journalEntries: [{ date: '2026-12-05', title: '', blocks: [row], mood: '😊', tags: ['Күнделік'] }],
      tasks: [{ title: 'Қайталау', date: '2026-12-05', dueTime: '00:00', completed: true, priority: 1 }],
      vocabulary: { languages: ['kk', 'ru', 'en'], words: [{
        translations: [{ languageCode: 'kk', value: 'кітап' }, { languageCode: 'ru', value: 'книга' }, { languageCode: 'en', value: 'book' }],
        favorite: true, learned: false, repetitions: 3, nextReview: '2026-12-09', tags: ['о б о'], example: 'Оқыдым',
      }] },
    }, images: [{ id: 'image-1', mimeType: 'image/png', base64: png }],
  });
  const { db, importDb } = database();
  const path = 'media/' + randomUUID() + '.png';
  try {
    const notebook = await insertImportedNotebook(importDb, data, new Map([['image-1', path]]), randomUUID);
    assert.equal(db.prepare('SELECT relative_path FROM notebook_page_media').get()?.relative_path, path);
    assert.equal(db.prepare('SELECT mime_type FROM media_assets').get()?.mime_type, 'image/png');
    assert.equal(db.prepare('SELECT mood FROM entries WHERE notebook_id=?').get(notebook)?.mood, '😊');
    const dbBlock = JSON.parse(String(db.prepare('SELECT payload_json FROM entry_blocks').get()?.payload_json));
    assert.equal(dbBlock.uri, path);
    assert.equal(db.prepare('SELECT reminder_id FROM tasks WHERE notebook_id=?').get(notebook)?.reminder_id, null);
    assert.equal(db.prepare('SELECT due_time FROM tasks WHERE notebook_id=?').get(notebook)?.due_time, '00:00');
    assert.deepEqual(db.prepare('SELECT language_code FROM vocabulary_notebook_languages ORDER BY display_order').all().map(r => r.language_code), ['kk', 'ru', 'en']);
    assert.deepEqual(db.prepare('SELECT value FROM vocabulary_translations ORDER BY display_order').all().map(r => r.value), ['кітап', 'книга', 'book']);
    assert.equal(db.prepare('SELECT repetitions FROM vocabulary_words').get()?.repetitions, 3);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM activity_events').get()?.total, 0);
    const packed = packNotebookPage({ title: '', blocks: [dbBlock], content: '', createdAt: data.exportedAt, updatedAt: data.exportedAt }, '\n', uri => {
      assert.equal(uri, path);
      return 'image-1';
    });
    assert.deepEqual(packed.blocks, [row]);
  } finally { db.close(); }
});

test('invalid JSON, versions, unexpected formatting and media traversal are rejected before import', () => {
  const fresh = () => JSON.parse(sample);
  const expectBad = (input: unknown, reason = 'invalid') => assert.throws(() => validateNotebookJson(input), (error: unknown) =>
    error instanceof NotebookJsonError && error.reason === reason);
  assert.throws(() => parseNotebookJson('{"format":'), NotebookJsonError);
  assert.throws(() => parseNotebookJson(' '.repeat(MAX_NOTEBOOK_BYTES + 1)), /size/u);
  expectBad({ ...fresh(), version: 3 }, 'version');
  expectBad({ ...fresh(), images: [{ id: '../secret', mimeType: 'image/png', base64: png }] });
  expectBad({ ...fresh(), notebook: { ...fresh().notebook, id: '../../etc/passwd' } });
  expectBad({ ...fresh(), notebook: { ...fresh().notebook, icon: 'constructor' } });
  const raw = fresh();
  raw.notebook.pages[0].blocks = [{ type: 'heading', level: 4, text: '' }];
  expectBad(raw);
  raw.notebook.pages[0].blocks = [{ type: 'paragraph', marks: [{ type: 'underline' }] }];
  expectBad(raw);
  raw.notebook.pages[0].blocks = [{ type: 'image', uri: 'file:///data/user/0/secret' }];
  expectBad(raw);
  raw.notebook.pages[0].blocks = [{ type: 'image', imageId: 'image-1' }];
  expectBad(raw, 'image');
  raw.images = [{ id: 'image-1', mimeType: 'image/png', base64: 'abcd' }];
  expectBad(raw, 'image');
  const pollution = sample.replace('"title": "Бағдарламалау • Programming"', '"__proto__": {}, "title": "Бағдарламалау • Programming"');
  assert.throws(() => parseNotebookJson(pollution), /notebook/u);
});

test('version 2 round-trips a custom cover while both versions preserve old notebook titles', async () => {
  const raw = JSON.parse(sample);
  const oldTitle = 'Қазақша, русский, english · '.repeat(11);
  const cover = { color: 'peach', icon: 'target' };
  const source = { ...raw, version: 2, notebook: { ...raw.notebook, title: oldTitle, cover } };
  const parsed = parseNotebookJson(JSON.stringify(source));
  assert.equal(parsed.version, 2);
  assert.deepEqual(parsed.notebook.cover, cover);
  assert.equal(parsed.notebook.title, oldTitle);
  const { db, importDb } = database();
  try {
    const id = await insertImportedNotebook(importDb, parsed, new Map(), randomUUID);
    const saved = db.prepare('SELECT title,theme_id,cover_color_id,cover_icon_id FROM notebooks WHERE id=?').get(id);
    assert.deepEqual({ ...saved }, { title: oldTitle, theme_id: 'warm', cover_color_id: 'peach', cover_icon_id: 'target' });
    const reExport = { ...parsed, notebook: { ...parsed.notebook, cover: { color: saved?.cover_color_id, icon: saved?.cover_icon_id } } };
    assert.deepEqual(parseNotebookJson(JSON.stringify(reExport)).notebook.cover, cover);
    const older = await insertImportedNotebook(importDb, parseNotebookJson(sample), new Map(), randomUUID);
    assert.equal(db.prepare('SELECT cover_color_id FROM notebooks WHERE id=?').get(older)?.cover_color_id, 'brown');
  } finally { db.close(); }
  const invalid = validateNotebookJson({ ...source, notebook: { ...source.notebook, cover: { color: '#123456', icon: '../../bad.svg', image: 'file:///private' } } });
  assert.deepEqual(invalid.notebook.cover, { color: 'brown', icon: 'dot' });
});

test('empty and large valid notebooks import, and a mid-import SQLite failure leaves existing rows intact', async () => {
  const document = parseNotebookJson(sample);
  const { db, importDb } = database();
  try {
    const empty = validateNotebookJson({ ...document, notebook: { ...document.notebook, pages: [] } });
    await insertImportedNotebook(importDb, empty, new Map(), randomUUID);
    const pages = Array.from({ length: 160 }, (_, i) => ({
      title: String(i), blocks: [{ type: 'paragraph', text: 'әлем '.repeat(120) }],
    }));
    const large = validateNotebookJson({ ...document, notebook: { ...document.notebook, pages } });
    const imported = await insertImportedNotebook(importDb, large, new Map(), randomUUID);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM notebook_pages WHERE notebook_id=?').get(imported)?.total, 160);
    db.exec("CREATE TRIGGER fail_second_page BEFORE INSERT ON notebook_pages WHEN NEW.sort_order = 1 BEGIN SELECT RAISE(ABORT, 'injected failure'); END;");
    await assert.rejects(insertImportedNotebook(importDb, document, new Map(), randomUUID), /injected failure/u);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM notebooks').get()?.total, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM notebook_pages').get()?.total, 160);
  } finally { db.close(); }
});

test('Shelf aligns the new-notebook cover with notebook covers and exposes transfer in the requested menus', () => {
  const shelf = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const dialogs = readFileSync(new URL('../src/components/LumiModal.tsx', import.meta.url), 'utf8');
  const cover = readFileSync(new URL('../src/components/NotebookCover.tsx', import.meta.url), 'utf8');
  assert.match(shelf, /shelf: \{[^}]*alignItems: 'flex-start'/u);
  assert.match(cover, /width = bookshelfCoverSize\.width/u);
  assert.match(cover, /height: bookshelfCoverSize\.height \* scale/u);
  assert.match(shelf, /addBook: \{ \.\.\.bookshelfCoverSize/u);
  assert.match(shelf, /<View style=\{styles.bookWrap\}><TouchableOpacity[^>]+/u);
  assert.match(shelf, /visible=\{createOptions\}[\s\S]*notebookCreateChoice[\s\S]*notebookImportChoice/u);
  assert.match(shelf, /label: msg\('uiDeleteNotebook'\)[^\n]+\n\s*\{ label: translate\('notebookExportChoice'\)[^\n]+\n\s*\]\}/u);
  assert.match(dialogs, /sheetKeyboard: \{ flex: 1/u);
  assert.match(dialogs, /paddingBottom: Math\.max\(30, bottom \+ 12\)/u);
});
