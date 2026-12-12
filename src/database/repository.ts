import { currentMessage as msg } from '../localization/useLanguage.ts';
import type * as SQLite from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { localDate, longestStreak, wordCount, writingStreak } from '@/utils/core';
import { resolveNotebookPageId } from '@/services/pageAutosave';
import type { Entry, EntryBlock, Notebook, NotebookPage, NotebookType, PlannerTask, VocabularyWord } from '@/types/models';
import { matchesVocabularySearch } from '@/utils/vocabulary';
import { defaultVocabularyLanguages, isValidVocabularyLanguageOrder, normalizeLegacyLanguageOrder, normalizeLegacyTranslationCodes } from '@/utils/vocabularyLanguages';
import { queryVocabularyPage, type VocabularySelection, type VocabularySort } from './vocabularyQueries.ts';
import { markVocabularyChanged } from './vocabularyRevision.ts';

const id = (): string => randomUUID();
const now = (): string => new Date().toISOString();

type NotebookRow = { id: string; title: string; type: NotebookType; icon: string; theme_id: Notebook['themeId']; sort_order: number; created_at: string; updated_at: string };
type EntryRow = { id: string; notebook_id: string; entry_date: string; title: string; content: string; blocks_json: string; mood: string | null; tags_json: string; created_at: string; updated_at: string };
type TaskRow = { reminder_id: string | null; id: string; notebook_id: string | null; task_date: string; title: string; priority: number; due_time: string | null; completed: number; sort_order: number; created_at: string };
type WordRow = { id: string; source: string; translation: string; source_language: string; target_language: string; example: string; example_translation: string; notes: string; favorite: number; learned: number; repetitions: number; next_review: string; created_at: string; vocabulary_notebook_id?: string | null; vocabulary_tags_json?: string | null };

const notebookModel = (r: NotebookRow): Notebook => ({ id: r.id, title: r.title, type: r.type, icon: r.icon, themeId: r.theme_id, sortOrder: r.sort_order, createdAt: r.created_at, updatedAt: r.updated_at });
const entryModel = (r: EntryRow): Entry => ({ id: r.id, notebookId: r.notebook_id, date: r.entry_date, title: r.title, content: r.content, blocks: JSON.parse(r.blocks_json) as EntryBlock[], mood: r.mood, tags: JSON.parse(r.tags_json) as string[], createdAt: r.created_at, updatedAt: r.updated_at });
const taskModel = (r: TaskRow): PlannerTask => ({ id: r.id, date: r.task_date, reminderId: r.reminder_id, title: r.title, priority: r.priority, dueTime: r.due_time, completed: Boolean(r.completed), sortOrder: r.sort_order, createdAt: r.created_at, ...(r.notebook_id ? { notebookId: r.notebook_id } : {}) });
const wordModel = (r: WordRow): VocabularyWord => ({ id: r.id, source: r.source, translation: r.translation, sourceLanguage: r.source_language, targetLanguage: r.target_language, example: r.example, exampleTranslation: r.example_translation, notes: r.notes, favorite: Boolean(r.favorite), learned: Boolean(r.learned), repetitions: r.repetitions, nextReview: r.next_review, createdAt: r.created_at, ...(r.vocabulary_notebook_id ? { notebookId: r.vocabulary_notebook_id } : {}), ...(r.vocabulary_tags_json ? { tags: JSON.parse(r.vocabulary_tags_json) as string[] } : {}) });

export async function listNotebooks(db: SQLite.SQLiteDatabase, type?: NotebookType): Promise<Notebook[]> {
  return (await db.getAllAsync<NotebookRow>(`SELECT * FROM notebooks ${type ? 'WHERE type=?' : ''} ORDER BY sort_order, created_at`, ...(type ? [type] : []))).map(notebookModel);
}
export async function createNotebook(db: SQLite.SQLiteDatabase, title: string, themeId = 'warm', type: NotebookType = 'general'): Promise<string> {
  const timestamp = now(); const newId = id();
  const order = await db.getFirstAsync<{ max: number | null }>('SELECT MAX(sort_order) AS max FROM notebooks');
  await db.runAsync('INSERT INTO notebooks(id,title,icon,theme_id,sort_order,created_at,updated_at,type) VALUES(?,?,?,?,?,?,?,?)', newId, title.trim(), 'book-open', (themeId || 'warm'), (order?.max ?? -1) + 1, timestamp, timestamp, type);
  return newId;
}
export async function updateNotebook(db: SQLite.SQLiteDatabase, notebookId: string, patch: { title?: string; themeId?: string }): Promise<void> {
  const fields: string[] = []; const values: (string | number)[] = [];
  if (patch.title !== undefined) { fields.push('title=?'); values.push(patch.title.trim()); }
  if (patch.themeId !== undefined) { fields.push('theme_id=?'); values.push(patch.themeId); }
  if (!fields.length) return;
  fields.push('updated_at=?'); values.push(now(), notebookId);
  await db.runAsync(`UPDATE notebooks SET ${fields.join(',')} WHERE id=?`, ...values);
}
export async function deleteNotebook(db: SQLite.SQLiteDatabase, notebookId: string): Promise<void> {
  await db.runAsync('DELETE FROM notebooks WHERE id=?', notebookId);
  markVocabularyChanged();
}
export async function reorderNotebook(db: SQLite.SQLiteDatabase, notebookId: string, direction: -1 | 1): Promise<void> {
  const rows = await listNotebooks(db); const index = rows.findIndex((item) => item.id === notebookId); const other = rows[index + direction];
  if (index < 0 || !other) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE notebooks SET sort_order=? WHERE id=?', other.sortOrder, notebookId);
    await db.runAsync('UPDATE notebooks SET sort_order=? WHERE id=?', rows[index]!.sortOrder, other.id);
  });
}
export async function getNotebook(db: SQLite.SQLiteDatabase, notebookId: string): Promise<Notebook | null> {
  const row = await db.getFirstAsync<NotebookRow>('SELECT * FROM notebooks WHERE id=?', notebookId);
  return row ? notebookModel(row) : null;
}

type NotebookPageRow = { id: string; notebook_id: string; title: string; content: string; blocks_json: string; sort_order: number; created_at: string; updated_at: string };
const pageModel = (r: NotebookPageRow): NotebookPage => ({ id: r.id, notebookId: r.notebook_id, title: r.title, content: r.content, blocks: JSON.parse(r.blocks_json) as EntryBlock[], sortOrder: r.sort_order, createdAt: r.created_at, updatedAt: r.updated_at });

export async function listNotebookPages(db: SQLite.SQLiteDatabase, notebookId: string): Promise<NotebookPage[]> {
  return (await db.getAllAsync<NotebookPageRow>('SELECT * FROM notebook_pages WHERE notebook_id=? ORDER BY sort_order,created_at,id', notebookId)).map(pageModel);
}
export async function getNotebookPage(db: SQLite.SQLiteDatabase, pageId: string): Promise<NotebookPage | null> {
  const row = await db.getFirstAsync<NotebookPageRow>('SELECT * FROM notebook_pages WHERE id=?', pageId);
  return row ? pageModel(row) : null;
}
export async function saveNotebookPage(db: SQLite.SQLiteDatabase, input: Pick<NotebookPage, 'notebookId' | 'title' | 'content' | 'blocks'>, pageId?: string): Promise<string> {
  // Берілген pageId жаңа бет үшін де сақталады: әйтпесе әр autosave жаңа жол қосады.
  const timestamp = now(); const current = pageId ? await getNotebookPage(db, pageId) : null; const actualId = resolveNotebookPageId(current?.id, pageId, id);
  const order = current?.sortOrder ?? ((await db.getFirstAsync<{ max: number | null }>('SELECT MAX(sort_order) AS max FROM notebook_pages WHERE notebook_id=?', input.notebookId))?.max ?? -1) + 1;
  await db.withTransactionAsync(async () => {
    await db.runAsync(`INSERT INTO notebook_pages(id,notebook_id,title,content,blocks_json,sort_order,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET notebook_id=excluded.notebook_id,title=excluded.title,content=excluded.content,
      blocks_json=excluded.blocks_json,updated_at=excluded.updated_at`, actualId, input.notebookId, input.title, input.content, JSON.stringify(input.blocks), order, current?.createdAt ?? timestamp, timestamp);
    await db.runAsync('DELETE FROM notebook_page_media WHERE page_id=?', actualId);
    for (const block of input.blocks) if (block.type === 'image' && block.uri?.startsWith('media/')) await db.runAsync('INSERT OR IGNORE INTO notebook_page_media(page_id,relative_path) VALUES(?,?)', actualId, block.uri);
    await db.runAsync('UPDATE notebooks SET updated_at=? WHERE id=?', timestamp, input.notebookId);
    const eventDate = localDate();
    await db.runAsync(`INSERT INTO activity_events(id,event_type,event_date,reference_id,created_at)
      SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM activity_events WHERE event_type='writing' AND event_date=? AND reference_id=?)`, id(), 'writing', eventDate, actualId, timestamp, eventDate, actualId);
  });
  return actualId;
}
export async function renameNotebookPage(db: SQLite.SQLiteDatabase, pageId: string, title: string): Promise<void> { await db.runAsync('UPDATE notebook_pages SET title=?,updated_at=? WHERE id=?', title.trim(), now(), pageId); }
export async function duplicateNotebookPage(db: SQLite.SQLiteDatabase, pageId: string): Promise<string | null> {
  const page = await getNotebookPage(db, pageId); if (!page) return null;
  return saveNotebookPage(db, { notebookId: page.notebookId, title: page.title ? `${page.title} (көшірме)` : '', content: page.content, blocks: page.blocks.map((block) => ({ ...block, id: id() })) });
}
export async function moveNotebookPage(db: SQLite.SQLiteDatabase, pageId: string, notebookId: string): Promise<void> {
  const order = (await db.getFirstAsync<{ max: number | null }>('SELECT MAX(sort_order) AS max FROM notebook_pages WHERE notebook_id=?', notebookId))?.max ?? -1;
  await db.runAsync('UPDATE notebook_pages SET notebook_id=?,sort_order=?,updated_at=? WHERE id=?', notebookId, order + 1, now(), pageId);
}
export async function deleteNotebookPage(db: SQLite.SQLiteDatabase, pageId: string): Promise<void> { await db.withTransactionAsync(async () => { await db.runAsync('DELETE FROM notebook_pages WHERE id=?', pageId); await db.runAsync("DELETE FROM activity_events WHERE event_type='writing' AND reference_id=?", pageId); }); }

export async function getEntry(db: SQLite.SQLiteDatabase, notebookId: string, date: string): Promise<Entry | null> {
  const row = await db.getFirstAsync<EntryRow>('SELECT * FROM entries WHERE notebook_id=? AND entry_date=?', notebookId, date);
  return row ? entryModel(row) : null;
}
export async function saveEntry(db: SQLite.SQLiteDatabase, input: Pick<Entry, 'notebookId' | 'date' | 'title' | 'content' | 'blocks' | 'mood' | 'tags'>, knownId?: string): Promise<string> {
  const timestamp = now(); const current = await getEntry(db, input.notebookId, input.date); const entryId = current?.id ?? knownId ?? id();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`INSERT INTO entries(id,notebook_id,entry_date,title,content,blocks_json,mood,tags_json,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(notebook_id,entry_date) DO UPDATE SET title=excluded.title,content=excluded.content,
      blocks_json=excluded.blocks_json,mood=excluded.mood,tags_json=excluded.tags_json,updated_at=excluded.updated_at`,
      entryId, input.notebookId, input.date, input.title, input.content, JSON.stringify(input.blocks), input.mood,
      JSON.stringify(input.tags), current?.createdAt ?? timestamp, timestamp);
    const row = await db.getFirstAsync<{ id: string }>('SELECT id FROM entries WHERE notebook_id=? AND entry_date=?', input.notebookId, input.date);
    const actualId = row?.id ?? entryId;
    await db.runAsync('DELETE FROM entry_blocks WHERE entry_id=?', actualId);
    await db.runAsync('DELETE FROM media_assets WHERE entry_id=?', actualId);
    for (let i = 0; i < input.blocks.length; i += 1) {
      const block = input.blocks[i]!;
      await db.runAsync('INSERT INTO entry_blocks(id,entry_id,block_order,block_type,payload_json) VALUES(?,?,?,?,?)', block.id, actualId, i, block.type, JSON.stringify(block));
      if (block.type === 'image' && block.uri?.startsWith('media/')) {
        const extension = block.uri.split('.').pop()?.toLowerCase() ?? 'jpg';
        const mime = extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
        await db.runAsync('INSERT INTO media_assets(id,entry_id,relative_path,mime_type,created_at) VALUES(?,?,?,?,?)', id(), actualId, block.uri, mime, timestamp);
      }
    }
    await db.runAsync(`INSERT INTO activity_events(id,event_type,event_date,reference_id,created_at)
      SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM activity_events WHERE event_type='writing' AND event_date=? AND reference_id=?)`, id(), 'writing', input.date, actualId, timestamp, input.date, actualId);
  });
  return entryId;
}
export async function listEntries(db: SQLite.SQLiteDatabase, notebookId?: string): Promise<Entry[]> {
  const sql = notebookId ? 'SELECT * FROM entries WHERE notebook_id=? ORDER BY entry_date DESC' : 'SELECT * FROM entries ORDER BY entry_date DESC';
  const rows = notebookId ? await db.getAllAsync<EntryRow>(sql, notebookId) : await db.getAllAsync<EntryRow>(sql);
  return rows.map(entryModel);
}
export async function deleteEntry(db: SQLite.SQLiteDatabase, entryId: string): Promise<void> { await db.runAsync('DELETE FROM entries WHERE id=?', entryId); }

export async function listTasks(db: SQLite.SQLiteDatabase, date: string, notebookId?: string): Promise<PlannerTask[]> {
  const rows = notebookId ? await db.getAllAsync<TaskRow>('SELECT * FROM tasks WHERE task_date=? AND (notebook_id=? OR (?=\'plans\' AND notebook_id IS NULL)) ORDER BY sort_order,created_at', date, notebookId, notebookId) : await db.getAllAsync<TaskRow>('SELECT * FROM tasks WHERE task_date=? ORDER BY sort_order,created_at', date);
  return rows.map(taskModel);
}
export async function listTaskPreview(db: SQLite.SQLiteDatabase, date: string) {
  const rows = await db.getAllAsync<{ title: string; completed: number }>(
    'SELECT title,completed FROM tasks WHERE task_date=? ORDER BY sort_order,created_at,id LIMIT 3', date);
  return rows.map((row) => ({ title: row.title, completed: Boolean(row.completed) }));
}
export async function getTask(db: SQLite.SQLiteDatabase, taskId: string): Promise<PlannerTask | null> {
  const row = await db.getFirstAsync<TaskRow>('SELECT * FROM tasks WHERE id=?', taskId);
  return row ? taskModel(row) : null;
}
export async function addTask(db: SQLite.SQLiteDatabase, date: string, title: string, priority = 0, dueTime: string | null = null, notebookId = 'plans', remind = false): Promise<void> {
  const exists = await db.getFirstAsync<{ id: string }>('SELECT id FROM notebooks WHERE id=?', notebookId);
  const scopedNotebookId = exists?.id ?? null;
  const max = await db.getFirstAsync<{ max: number | null }>('SELECT MAX(sort_order) AS max FROM tasks WHERE task_date=? AND notebook_id IS ?', date, scopedNotebookId);
  const taskId = id();
  await db.runAsync('INSERT INTO tasks(reminder_id,id,notebook_id,task_date,title,priority,due_time,completed,sort_order,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', remind ? 'lumi-task-'+taskId : null, taskId, scopedNotebookId, date, title.trim(), priority, dueTime, 0, (max?.max ?? -1) + 1, now());
}
export async function updateTask(db: SQLite.SQLiteDatabase, taskId: string, patch: { remind?: boolean; title?: string; completed?: boolean; priority?: number; dueTime?: string | null }): Promise<void> {
  await db.runAsync(
    'UPDATE tasks SET title=COALESCE(?,title),completed=COALESCE(?,completed),priority=COALESCE(?,priority),due_time=CASE WHEN ? THEN ? ELSE due_time END,reminder_id=CASE WHEN ? THEN ? ELSE reminder_id END WHERE id=?',
    patch.title?.trim() ?? null, patch.completed === undefined ? null : Number(patch.completed), patch.priority ?? null,
    Number(patch.dueTime !== undefined), patch.dueTime ?? null, Number(patch.remind !== undefined), patch.remind ? 'lumi-task-'+taskId : null, taskId
  );
}
export async function deleteTask(db: SQLite.SQLiteDatabase, taskId: string): Promise<void> { await db.runAsync('DELETE FROM tasks WHERE id=?', taskId); }
export async function moveTask(db: SQLite.SQLiteDatabase, task: PlannerTask, date: string): Promise<void> {
  const order = await db.getFirstAsync<{ max: number | null }>('SELECT MAX(sort_order) AS max FROM tasks WHERE task_date=? AND notebook_id IS ?', date, task.notebookId ?? null);
  await db.runAsync('UPDATE tasks SET task_date=?,completed=0,sort_order=? WHERE id=?', date, (order?.max ?? -1) + 1, task.id);
}
export async function reorderTask(db: SQLite.SQLiteDatabase, date: string, taskId: string, direction: -1 | 1): Promise<void> {
  const task = await getTask(db, taskId); const rows = await listTasks(db, date, task?.notebookId); const index = rows.findIndex((item) => item.id === taskId); const other = rows[index + direction];
  if (index < 0 || !other) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE tasks SET sort_order=? WHERE id=?', other.sortOrder, taskId);
    await db.runAsync('UPDATE tasks SET sort_order=? WHERE id=?', rows[index]!.sortOrder, other.id);
  });
}

export async function listWords(db: SQLite.SQLiteDatabase, query = '', sort: VocabularySort = 'due', notebookId?: string, includeUnassigned = true): Promise<VocabularyWord[]> {
  const ordering = sort === 'alphabetical' ? 'w.source COLLATE NOCASE, w.translation COLLATE NOCASE' : sort === 'newest' ? 'w.created_at DESC, w.source COLLATE NOCASE' : 'w.favorite DESC, w.next_review, w.created_at DESC';
  const scope = notebookId ? (includeUnassigned ? '(ve.notebook_id=? OR ve.notebook_id IS NULL)' : 've.notebook_id=?') : '1=1';
  // Search is applied after the translations are attached: SQLite LIKE folds only ASCII case.
  const rows = await db.getAllAsync<WordRow>(`SELECT w.*,ve.notebook_id AS vocabulary_notebook_id,ve.tags_json AS vocabulary_tags_json FROM vocabulary_words w LEFT JOIN vocabulary_entries ve ON ve.id=w.id WHERE ${scope} ORDER BY ${ordering}`, ...(notebookId ? [notebookId] : []));
  const words = await hydrateVocabularyWords(db, rows);
  return query.trim() ? words.filter((word) => matchesVocabularySearch(word, query)) : words;
}

export async function listVocabularyPage(db: SQLite.SQLiteDatabase, selection: VocabularySelection, offset: number): Promise<VocabularyWord[]> {
  return hydrateVocabularyWords(db, await queryVocabularyPage<WordRow>(db, selection, offset));
}

export async function getVocabularyWordsByIds(db: SQLite.SQLiteDatabase, ids: readonly string[]): Promise<VocabularyWord[]> {
  if (!ids.length) return [];
  const rows = await db.getAllAsync<WordRow>(`SELECT w.*,ve.notebook_id AS vocabulary_notebook_id,ve.tags_json AS vocabulary_tags_json
    FROM vocabulary_words w LEFT JOIN vocabulary_entries ve ON ve.id=w.id WHERE w.id IN (${ids.map(() => '?').join(',')})`, ...ids);
  return hydrateVocabularyWords(db, rows);
}

async function hydrateVocabularyWords(db: SQLite.SQLiteDatabase, rows: readonly WordRow[]): Promise<VocabularyWord[]> {
  const words = rows.map(wordModel); const translationsByWord = new Map<string, VocabularyWord['translations']>();
  for (let offset = 0; offset < words.length; offset += 900) {
    const batch = words.slice(offset, offset + 900); if (!batch.length) continue;
    const placeholders = batch.map(() => '?').join(',');
    const translations = await db.getAllAsync<{ id: string; entry_id: string; language_code: string; value: string; display_order: number }>(`SELECT id,entry_id,language_code,value,display_order FROM vocabulary_translations WHERE entry_id IN (${placeholders}) ORDER BY entry_id,display_order,id`, ...batch.map((word) => word.id));
    for (const item of translations) {
      const current = translationsByWord.get(item.entry_id) ?? [];
      current.push({ id: item.id, entryId: item.entry_id, languageCode: item.language_code, value: item.value, displayOrder: item.display_order });
      translationsByWord.set(item.entry_id, current);
    }
  }
  for (const word of words) {
    word.translations = translationsByWord.get(word.id) ?? [];
    if (word.translations.length) {
      word.source = word.translations[0]?.value ?? word.source;
      word.sourceLanguage = word.translations[0]?.languageCode ?? word.sourceLanguage;
      word.translation = word.translations[1]?.value ?? word.translation;
      word.targetLanguage = word.translations[1]?.languageCode ?? word.targetLanguage;
    }
  }
  return words;
}
export async function saveWord(db: SQLite.SQLiteDatabase, input: Partial<VocabularyWord> & Pick<VocabularyWord, 'source' | 'translation'>): Promise<void> {
  const wordId = input.id ?? id(); const date = localDate();
  const created = input.createdAt ?? now(); const changed = now();
  await db.withTransactionAsync(async () => {
  await db.runAsync(`INSERT INTO vocabulary_words(id,source,translation,source_language,target_language,example,example_translation,notes,favorite,learned,repetitions,next_review,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET source=excluded.source,translation=excluded.translation,
    source_language=excluded.source_language,target_language=excluded.target_language,example=excluded.example,
    example_translation=excluded.example_translation,notes=excluded.notes,favorite=excluded.favorite,learned=excluded.learned`,
    wordId, input.source.trim(), input.translation.trim(), input.sourceLanguage ?? 'en', input.targetLanguage ?? 'kk', input.example ?? '',
    input.exampleTranslation ?? '', input.notes ?? '', input.favorite ? 1 : 0, input.learned ? 1 : 0, input.repetitions ?? 0, input.nextReview ?? date, created);
  await db.runAsync(`INSERT INTO vocabulary_entries(id,notebook_id,example,example_translation,notes,tags_json,favorite,learned,repetitions,next_review,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET example=excluded.example,example_translation=excluded.example_translation,
    notes=excluded.notes,tags_json=excluded.tags_json,favorite=excluded.favorite,learned=excluded.learned,updated_at=excluded.updated_at`, wordId, input.notebookId ?? null,
    input.example ?? '', input.exampleTranslation ?? '', input.notes ?? '', JSON.stringify(input.tags ?? []), input.favorite ? 1 : 0, input.learned ? 1 : 0, input.repetitions ?? 0, input.nextReview ?? date, created, changed);
  const pair = input.translations?.length ? input.translations.map((item) => ({ languageCode: item.languageCode, value: item.value.trim() })).filter((item) => item.value) : [{ languageCode: input.sourceLanguage ?? 'en', value: input.source.trim() }, { languageCode: input.targetLanguage ?? 'kk', value: input.translation.trim() }];
  if (new Set(pair.map((item) => item.languageCode)).size !== pair.length) throw new Error(msg('duplicateLanguage'));
  await db.runAsync('DELETE FROM vocabulary_translations WHERE entry_id=?', wordId);
  for (let index = 0; index < pair.length; index += 1) { const item = pair[index]!; await db.runAsync('INSERT INTO vocabulary_translations(id,entry_id,language_code,value,display_order) VALUES(?,?,?,?,?)', `${wordId}:legacy:${item.languageCode}`, wordId, item.languageCode, item.value, index); }
  });
  markVocabularyChanged();
}
export type MultilingualWordInput = { id?: string; notebookId?: string; translations: { id?: string; languageCode: string; value: string }[]; example?: string; exampleTranslation?: string; notes?: string; tags?: string[]; favorite?: boolean; learned?: boolean; repetitions?: number; nextReview?: string; createdAt?: string };
type PreparedWord = { input: MultilingualWordInput; clean: { id?: string; languageCode: string; value: string }[]; wordId: string };
function prepareMultilingualWord(input: MultilingualWordInput): PreparedWord {
  const rows = input.translations.map((item) => ({ ...item, value: item.value.trim() })).filter((item) => item.value);
  if (rows.length < 2) throw new Error(msg('twoWords'));
  if (new Set(rows.map((item) => item.languageCode)).size !== rows.length) throw new Error(msg('duplicateLanguage'));
  return { input, clean: normalizeLegacyTranslationCodes(rows), wordId: input.id ?? id() };
}
/** Writes one validated entry; callers own the transaction. */
async function writeMultilingualWord(db: SQLite.SQLiteDatabase, { input, clean, wordId }: PreparedWord): Promise<void> {
  const timestamp = now(); const date = localDate(); const first = clean[0]!; const second = clean[1]!;
  const existing = await db.getFirstAsync<{ example: string; example_translation: string; notes: string; favorite: number; learned: number; repetitions: number; next_review: string; created_at: string; notebook_id: string | null; tags_json: string }>(
    `SELECT w.example,w.example_translation,w.notes,w.favorite,w.learned,w.repetitions,w.next_review,w.created_at,ve.notebook_id,ve.tags_json
     FROM vocabulary_words w LEFT JOIN vocabulary_entries ve ON ve.id=w.id WHERE w.id=?`, wordId);
  const existingTranslations = await db.getAllAsync<{ id: string; language_code: string }>('SELECT id,language_code FROM vocabulary_translations WHERE entry_id=?', wordId);
  const existingByLanguage = new Map(existingTranslations.map((item) => [item.language_code, item.id]));
  const example = input.example ?? existing?.example ?? '';
  const exampleTranslation = input.exampleTranslation ?? existing?.example_translation ?? '';
  const notes = input.notes ?? existing?.notes ?? '';
  const favorite = input.favorite ?? Boolean(existing?.favorite);
  const learned = input.learned ?? Boolean(existing?.learned);
  const repetitions = input.repetitions ?? existing?.repetitions ?? 0;
  const nextReview = input.nextReview ?? existing?.next_review ?? date;
  const createdAt = input.createdAt ?? existing?.created_at ?? timestamp;
  const notebookId = input.notebookId ?? existing?.notebook_id ?? null;
  const tags = input.tags ?? (existing?.tags_json ? JSON.parse(existing.tags_json) as string[] : []);
  await db.runAsync(`INSERT INTO vocabulary_words(id,source,translation,source_language,target_language,example,example_translation,notes,favorite,learned,repetitions,next_review,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET source=excluded.source,translation=excluded.translation,source_language=excluded.source_language,
    target_language=excluded.target_language,example=excluded.example,example_translation=excluded.example_translation,notes=excluded.notes,favorite=excluded.favorite,learned=excluded.learned`,
    wordId, first.value, second.value, first.languageCode, second.languageCode, example, exampleTranslation, notes, favorite ? 1 : 0, learned ? 1 : 0, repetitions, nextReview, createdAt);
  await db.runAsync(`INSERT INTO vocabulary_entries(id,notebook_id,example,example_translation,notes,tags_json,favorite,learned,repetitions,next_review,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET notebook_id=excluded.notebook_id,example=excluded.example,example_translation=excluded.example_translation,
    notes=excluded.notes,tags_json=excluded.tags_json,favorite=excluded.favorite,learned=excluded.learned,updated_at=excluded.updated_at`, wordId, notebookId, example, exampleTranslation, notes, JSON.stringify(tags), favorite ? 1 : 0, learned ? 1 : 0, repetitions, nextReview, createdAt, timestamp);
  const retainedLanguages = new Set(clean.map((item) => item.languageCode));
  for (const item of existingTranslations) if (!retainedLanguages.has(item.language_code)) await db.runAsync('DELETE FROM vocabulary_translations WHERE id=?', item.id);
  for (let index = 0; index < clean.length; index += 1) {
    const item = clean[index]!;
    const translationId = existingByLanguage.get(item.languageCode) ?? item.id ?? `${wordId}:lang:${item.languageCode}`;
    await db.runAsync(`INSERT INTO vocabulary_translations(id,entry_id,language_code,value,display_order) VALUES(?,?,?,?,?)
      ON CONFLICT(entry_id,language_code) DO UPDATE SET value=excluded.value,display_order=excluded.display_order`, translationId, wordId, item.languageCode, item.value, index);
  }
}
export async function saveMultilingualWord(db: SQLite.SQLiteDatabase, input: MultilingualWordInput): Promise<string> {
  const prepared = prepareMultilingualWord(input);
  await db.withTransactionAsync(() => writeMultilingualWord(db, prepared));
  markVocabularyChanged();
  return prepared.wordId;
}
/** Saves many entries in one transaction: every row is validated first, and a failure saves none. */
export async function saveMultilingualWords(db: SQLite.SQLiteDatabase, inputs: readonly MultilingualWordInput[]): Promise<string[]> {
  const prepared = inputs.map(prepareMultilingualWord);
  await db.withTransactionAsync(async () => { for (const item of prepared) await writeMultilingualWord(db, item); });
  if (prepared.length) markVocabularyChanged();
  return prepared.map((item) => item.wordId);
}
export async function listVocabularyLanguages(db: SQLite.SQLiteDatabase, notebookId: string): Promise<string[]> {
  const configured = await db.getAllAsync<{ language_code: string }>('SELECT language_code FROM vocabulary_notebook_languages WHERE notebook_id=? ORDER BY display_order,language_code', notebookId);
  if (configured.length) return configured.map((row) => row.language_code);
  const legacy = await db.getAllAsync<{ language_code: string }>('SELECT DISTINCT language_code FROM vocabulary_translations WHERE entry_id IN (SELECT id FROM vocabulary_entries WHERE notebook_id IS NULL) ORDER BY language_code');
  return legacy.length ? normalizeLegacyLanguageOrder(legacy.map((row) => row.language_code)) : [...defaultVocabularyLanguages];
}
export async function saveVocabularyLanguages(db: SQLite.SQLiteDatabase, notebookId: string, languages: readonly string[]): Promise<void> {
  if (!isValidVocabularyLanguageOrder(languages)) throw new Error(msg('languagePickerOrderInvalid'));
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync('DELETE FROM vocabulary_notebook_languages WHERE notebook_id=?', notebookId);
    for (const [index, code] of languages.entries()) {
      await txn.runAsync('INSERT INTO vocabulary_notebook_languages(notebook_id,language_code,display_order) VALUES(?,?,?)', notebookId, code, index);
    }
  });
}
export async function deleteWord(db: SQLite.SQLiteDatabase, wordId: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM vocabulary_entries WHERE id=?', wordId);
    await db.runAsync('DELETE FROM vocabulary_words WHERE id=?', wordId);
  });
  markVocabularyChanged();
}
export async function setWordFavorite(db: SQLite.SQLiteDatabase, wordId: string, favorite: boolean): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync('UPDATE vocabulary_words SET favorite=? WHERE id=?', Number(favorite), wordId);
    await txn.runAsync('UPDATE vocabulary_entries SET favorite=?,updated_at=? WHERE id=?', Number(favorite), now(), wordId);
  });
  markVocabularyChanged();
}
export async function setWordLearningStatus(db: SQLite.SQLiteDatabase, wordId: string, learned: boolean): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE vocabulary_words SET learned=?,repetitions=CASE WHEN ?=1 THEN repetitions ELSE 0 END,next_review=CASE WHEN ?=1 THEN next_review ELSE ? END WHERE id=?', learned ? 1 : 0, learned ? 1 : 0, learned ? 1 : 0, localDate(), wordId);
    await db.runAsync('UPDATE vocabulary_entries SET learned=?,repetitions=CASE WHEN ?=1 THEN repetitions ELSE 0 END,next_review=CASE WHEN ?=1 THEN next_review ELSE ? END,updated_at=? WHERE id=?', learned ? 1 : 0, learned ? 1 : 0, learned ? 1 : 0, localDate(), now(), wordId);
  });
  markVocabularyChanged();
}
export async function reviewWord(db: SQLite.SQLiteDatabase, word: VocabularyWord, remembered: boolean, nextDate: string, repetitions: number): Promise<void> {
  const date = localDate();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE vocabulary_words SET repetitions=?,next_review=?,learned=? WHERE id=?', repetitions, nextDate, remembered && repetitions >= 5 ? 1 : 0, word.id);
    await db.runAsync('UPDATE vocabulary_entries SET repetitions=?,next_review=?,learned=?,updated_at=? WHERE id=?', repetitions, nextDate, remembered && repetitions >= 5 ? 1 : 0, now(), word.id);
    await db.runAsync('INSERT INTO vocabulary_reviews(id,word_id,reviewed_at,remembered,repetition,next_review) VALUES(?,?,?,?,?,?)', id(), word.id, date, remembered ? 1 : 0, repetitions, nextDate);
    await db.runAsync('INSERT INTO activity_events(id,event_type,event_date,reference_id,created_at) VALUES(?,?,?,?,?)', id(), 'review', date, word.id, now());
  });
  markVocabularyChanged();
}
export async function getNotebookItemCounts(db: SQLite.SQLiteDatabase): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ id: string; count: number }>(`
    WITH counts AS (
      SELECT notebook_id, 'journal' AS kind, COUNT(*) AS amount FROM entries GROUP BY notebook_id
      UNION ALL SELECT notebook_id, 'general', COUNT(*) FROM notebook_pages GROUP BY notebook_id
      UNION ALL SELECT notebook_id, 'planner', COUNT(*) FROM tasks GROUP BY notebook_id
      UNION ALL SELECT ve.notebook_id, 'vocabulary', COUNT(*) FROM vocabulary_words w
        LEFT JOIN vocabulary_entries ve ON ve.id=w.id GROUP BY ve.notebook_id
    )
    SELECT n.id, COALESCE(c.amount,0) + CASE WHEN n.type='vocabulary' THEN
      COALESCE((SELECT amount FROM counts WHERE notebook_id IS NULL AND kind='vocabulary'),0) ELSE 0 END AS count
    FROM notebooks n LEFT JOIN counts c ON c.notebook_id=n.id AND c.kind=n.type`);
  return Object.fromEntries(rows.map(({ id, count }) => [id, count]));
}

export async function getStats(db: SQLite.SQLiteDatabase, wordTotals: 'all' | 'journal' | 'none' = 'all'): Promise<{ entries: number; words: number; tasksDone: number; tasksTotal: number; wordsReviewedToday: number; wordsLearned: number; totalWords: number; streak: number; longest: number; monthlyDays: string[] }> {
  const [entryDateRows, pageDateRows, textRows, counts] = await Promise.all([
    db.getAllAsync<{ entry_date: string }>('SELECT DISTINCT entry_date FROM entries WHERE content<>\'\' OR title<>\'\''),
    db.getAllAsync<{ entry_date: string }>("SELECT DISTINCT substr(updated_at,1,10) AS entry_date FROM notebook_pages WHERE content<>'' OR title<>''"),
    wordTotals === 'none' ? [] : db.getAllAsync<{ title: string; content: string }>('SELECT title,content FROM entries' +
      (wordTotals === 'all' ? ' UNION ALL SELECT title,content FROM notebook_pages' : '')),
    db.getFirstAsync<{ entries: number; words: number; tasksDone: number; tasksTotal: number; reviewed: number; learned: number }>(`SELECT
      (SELECT COUNT(*) FROM entries WHERE title<>'' OR content<>'' OR tags_json<>'[]' OR mood IS NOT NULL)
        + (SELECT COUNT(*) FROM notebook_pages WHERE title<>'' OR content<>'' OR blocks_json<>'[]') AS entries,
      (SELECT COUNT(*) FROM vocabulary_words) AS words,
      (SELECT COUNT(*) FROM tasks WHERE completed=1) AS tasksDone,
      (SELECT COUNT(*) FROM tasks) AS tasksTotal,
      (SELECT COUNT(*) FROM vocabulary_reviews WHERE reviewed_at=?) AS reviewed,
      (SELECT COUNT(*) FROM vocabulary_words WHERE learned=1) AS learned`, localDate()),
  ]);
  const entryDates = [...new Set([...entryDateRows, ...pageDateRows].map((row) => row.entry_date))];
  const wordsWritten = textRows.reduce((sum, row) => sum + wordCount(`${row.title} ${row.content}`), 0);
  const month = localDate().slice(0, 7);
  return { entries: counts?.entries ?? 0, words: counts?.words ?? 0, tasksDone: counts?.tasksDone ?? 0, tasksTotal: counts?.tasksTotal ?? 0, wordsReviewedToday: counts?.reviewed ?? 0, wordsLearned: counts?.learned ?? 0, totalWords: wordsWritten, streak: writingStreak(entryDates), longest: longestStreak(entryDates), monthlyDays: entryDates.filter((date) => date.startsWith(month)) };
}
