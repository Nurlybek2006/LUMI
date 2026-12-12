import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { migrations } from '../src/database/migrations.ts';
import { insertNotebookMetadata, updateNotebookMetadata, validateNotebookTitle } from '../src/database/notebookMetadata.ts';
import { languages, translate, type Language } from '../src/localization/catalog.ts';
import { coverColorName, coverIconName, coverMessageKeys } from '../src/localization/notebookCoverLabels.ts';
import { contrastRatio } from '../src/services/appearance.ts';
import { coverColorIds, coverColors, coverIconIds, defaultNotebookCover, limitNotebookTitleInput, notebookCoverInk, notebookTitleLength, notebookTitleProblem, resolveNotebookCover } from '../src/utils/notebookCover.ts';
import { parsePageIndex, resolveNotebookPageIndex, resolvePageIndex } from '../src/utils/pageTurn.ts';

const file = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const time = '2026-12-13T10:00:00.000Z';

test('page lookup returns one index and rejects invalid, out-of-range and empty notebook requests', () => {
  for (const page of [1, 7, 50, 134]) assert.equal(parsePageIndex(String(page), 134), page - 1);
  for (const input of ['', ' ', '0', '-1', '7.0', '1,4', '1e2', '135', '1 3', 'Infinity', '¹', '999999999999999999999']) {
    assert.equal(parsePageIndex(input, 134), null, input);
  }
  assert.equal(parsePageIndex('1', 0), null);
  assert.equal(parsePageIndex('1', 1), 0);
  assert.equal(parsePageIndex('2', 1), null);
  for (const localized of ['１３４', '١٣٤', '۱۳۴', '१३४']) assert.equal(parsePageIndex(localized, 134), 133);
});

test('both reader kinds stop speech before selecting and preserve stable bookmarked page IDs', () => {
  const ordered = Array.from({ length: 134 }, (_, index) => ({ id: `p-${index + 1}` }));
  const selected = parsePageIndex('134', ordered.length)!;
  const bookmark = JSON.stringify({ pageId: ordered[selected]?.id, index: selected });
  assert.equal(resolveNotebookPageIndex(bookmark, [{ id: 'added' }, ...ordered]), 134);
  const journal = ordered.map(({ id }) => ({ entryId: id, date: '2026-12-13', segment: 0 }));
  const journalBookmark = JSON.stringify({ entryId: journal[selected]?.entryId, segment: 0 });
  assert.equal(resolvePageIndex(journalBookmark, [journal[0]!, ...journal]), 134);
  const reader = file('app/notebook/[id].tsx');
  assert.match(reader, /const selectJournalPage[\s\S]*?speech\.stop\(speechOwner\);[\s\S]*?setPageIndex\(target\)/u);
  assert.match(reader, /const setIndex[\s\S]*?speech\.stop\(speechOwner\);[\s\S]*?setBookmark\(location\)/u);
  assert.match(reader, /NotebookPageJump[^\n]+onSelect=\{selectJournalPage\}/u);
  assert.match(reader, /NotebookPageJump[^\n]+onSelect=\{setIndex\}/u);
  const jump = file('src/components/NotebookPageJump.tsx');
  assert.match(jump, /keyboardType="number-pad"/u);
  assert.match(jump, /onSelect\(index\);[\s\S]*?onClose\(\)/u);
  assert.match(file('src/components/book/BookPager.tsx'), /key=\{pageIds\[index\]\}>\{renderPage\(index\)\}/u);
});

test('all 24 colors and 12 icons are valid, localized and high contrast', () => {
  assert.equal(new Set(coverColorIds).size, 24);
  assert.equal(new Set(coverIconIds).size, 12);
  assert.deepEqual(defaultNotebookCover, { color: 'white', icon: 'none' });
  for (const color of Object.values(coverColors)) assert.ok(contrastRatio(notebookCoverInk(color), color) >= 4.5, color);
  for (const language of Object.keys(languages) as Language[]) {
    assert.ok(coverColorIds.every(color => coverColorName(language, color).trim()), language);
    assert.ok(coverIconIds.every(icon => coverIconName(language, icon).trim()), language);
    assert.ok(coverMessageKeys.every(key => translate(language, key).trim()), language);
  }
});

test('new titles use a 20-character Unicode limit while unchanged old titles remain editable', () => {
  const word = 'Қазақша';
  assert.equal(notebookTitleLength(word), 7);
  assert.equal(notebookTitleLength('И\u0306' + 'e\u0301' + '👩🏽‍💻' + '🇰🇿'), 4);
  const exact = 'Қ'.repeat(19) + '👩🏽‍💻';
  assert.equal(validateNotebookTitle(exact), exact);
  assert.throws(() => validateNotebookTitle('   '));
  assert.throws(() => validateNotebookTitle(exact + 'ә'));
  assert.equal(limitNotebookTitleInput(exact + 'ә', exact), exact);
  const legacy = 'Бұрыннан бар өте ұзын дәптер атауы';
  assert.equal(notebookTitleProblem(legacy, legacy), undefined);
  assert.equal(notebookTitleProblem(legacy.slice(0, -1), legacy), 'coverTitleLimit');
  assert.equal(limitNotebookTitleInput(legacy.slice(0, -1), legacy, legacy), legacy.slice(0, -1));
  assert.equal(notebookTitleProblem('Қысқа атау', legacy), undefined);
});

test('cover migration and editor saves retain IDs, paper theme, pages and bookmarks', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const migration of migrations.filter(item => item.version < 11)) db.exec(migration.sql);
    const legacy = 'Көшіру кезінде өзгеріссіз қалатын ұзын атау';
    db.prepare("INSERT INTO notebooks(id,title,type,icon,theme_id,created_at,updated_at) VALUES('old',?,'general','book-open','winter',?,?)").run(legacy, time, time);
    db.prepare("INSERT INTO notebook_pages(id,notebook_id,title,content,blocks_json,created_at,updated_at) VALUES('page','old','Title','Stored content','[]',?,?)").run(time, time);
    const mark = JSON.stringify({ pageId: 'page', index: 0 });
    db.prepare("INSERT INTO app_settings(key,value) VALUES('reading:old',?)").run(mark);
    db.exec(migrations.find(item => item.version === 11)!.sql);
    const book = () => ({ ...db.prepare("SELECT id,title,theme_id,cover_color_id,cover_icon_id FROM notebooks WHERE id='old'").get() });
    assert.deepEqual(book(), { id: 'old', title: legacy, theme_id: 'winter', cover_color_id: 'blue', cover_icon_id: 'snowflake' });

    const writer = { async runAsync(sql: string, ...params: (number | string)[]) { return db.prepare(sql).run(...params); } };
    await updateNotebookMetadata(writer, 'old', time, { cover: { color: 'emerald', icon: 'snowflake' } });
    assert.equal(book().cover_icon_id, 'snowflake');
    await updateNotebookMetadata(writer, 'old', time, { cover: { color: 'emerald', icon: 'moon' } });
    assert.equal(book().cover_color_id, 'emerald');
    assert.equal(book().title, legacy);
    assert.equal(book().theme_id, 'winter');
    await assert.rejects(updateNotebookMetadata(writer, 'old', time, { title: 'А'.repeat(21), cover: { color: 'gold', icon: 'sun' } }));
    assert.equal(book().cover_color_id, 'emerald');
    assert.equal(db.prepare("SELECT content FROM notebook_pages WHERE id='page'").get()?.content, 'Stored content');
    assert.equal(db.prepare("SELECT value FROM app_settings WHERE key='reading:old'").get()?.value, mark);
    await insertNotebookMetadata(writer, { id: 'new', title: validateNotebookTitle('Жаңа дәптер'), type: 'general', icon: 'book-open', themeId: 'midnight', timestamp: time, cover: defaultNotebookCover });
    assert.deepEqual({ ...db.prepare("SELECT cover_color_id,cover_icon_id FROM notebooks WHERE id='new'").get() }, { cover_color_id: 'white', cover_icon_id: 'none' });
    assert.deepEqual(resolveNotebookCover(null, 'unknown', '../../bad.png'), defaultNotebookCover);
  } finally { db.close(); }
});

test('editor cancellation leaves drafts in memory and both surfaces use the same cover', () => {
  const editor = file('app/notebook-cover.tsx');
  const shelf = file('app/(tabs)/index.tsx');
  assert.match(editor, /usePreventRemove\(saving \|\| \(loaded && dirty\)/u);
  const discard = editor.match(/onConfirm=\{\(\) => \{ const action = discard;([^\n]+)/u)?.[1];
  assert.ok(discard);
  assert.match(discard, /action\?\.repeat\(\)/u);
  assert.doesNotMatch(discard, /createNotebook|updateNotebook|submit/u);
  assert.match(editor, /titleChanged \? \{ title: draft\.title \}/u);
  assert.match(editor, /<ScrollView horizontal[^\n]+onLayout=[^\n]+\n\s+\{coverIconIds\.map/u);
  assert.doesNotMatch(editor, /snapTo|pagingEnabled/u);
  assert.match(shelf, /<FlatList horizontal/u);
  assert.match(shelf, /<NotebookCover [^\n]+cover=\{book\.cover\}/u);
  assert.match(editor, /<NotebookCover cover=\{draft\.cover\}/u);
});
