import { vocabularyLanguageCodes } from '../utils/vocabularyLanguages.ts';

export const VOCABULARY_PAGE_SIZE = 50;

export type VocabularySort = 'due' | 'alphabetical' | 'newest';
export type VocabularyFilter = 'all' | 'due' | 'learned' | 'favorite' | 'unlearned' | 'legacy';
export type VocabularySelection = {
  notebookId?: string;
  includeUnassigned?: boolean;
  filter?: VocabularyFilter;
  today: string;
  query?: string;
  sort?: VocabularySort;
  highlightId?: string;
};

type Binding = string | number;
type QueryDatabase = {
  getAllAsync<T>(sql: string, ...params: Binding[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: Binding[]): Promise<T | null>;
};

const fromWords = 'FROM vocabulary_words w LEFT JOIN vocabulary_entries ve ON ve.id=w.id';
const orderBy: Record<VocabularySort, string> = {
  due: 'w.favorite DESC, w.next_review, w.created_at DESC, w.id',
  alphabetical: 'w.source COLLATE NOCASE, w.translation COLLATE NOCASE, w.id',
  newest: 'w.created_at DESC, w.source COLLATE NOCASE, w.id',
};

function searchGlob(text: string): string {
  const escaped: Record<string, string> = { '[': '[[]', '?': '[?]', '*': '[*]' };
  return '*' + Array.from(text, (character) => {
    const forms = [...new Set([character, character.toLowerCase(), character.toUpperCase()])]
      .filter((form) => Array.from(form).length === 1);
    return forms.length > 1 ? `[${forms.join('')}]` : escaped[character] ?? character;
  }).join('') + '*';
}

function selectionWhere(selection: VocabularySelection) {
  const clauses: string[] = [];
  const args: Binding[] = [];
  if (selection.notebookId) {
    clauses.push(selection.includeUnassigned ? '(ve.notebook_id=? OR ve.notebook_id IS NULL)' : 've.notebook_id=?');
    args.push(selection.notebookId);
  }
  switch (selection.filter) {
    case 'favorite': clauses.push('w.favorite=1'); break;
    case 'learned': clauses.push('w.learned=1'); break;
    case 'unlearned': clauses.push('w.learned=0'); break;
    case 'due': clauses.push('w.learned=0 AND w.next_review<=?'); args.push(selection.today); break;
    case 'legacy': clauses.push(legacyLanguage); break;
  }
  const needle = selection.query?.trim();
  if (needle) {
    const patterns = [...new Set([needle, needle.normalize('NFKC'), needle.normalize('NFD')])].map(searchGlob);
    clauses.push('(' + patterns.map(() => `(w.source GLOB ? OR w.translation GLOB ? OR EXISTS (
      SELECT 1 FROM vocabulary_translations vt WHERE vt.entry_id=w.id AND vt.value GLOB ?))`).join(' OR ') + ')');
    for (const pattern of patterns) args.push(pattern, pattern, pattern);
  }
  return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', args };
}

const codes = vocabularyLanguageCodes.map((code) => `'${code}'`).join(',');
const legacyLanguage = `(EXISTS (SELECT 1 FROM vocabulary_translations vt WHERE vt.entry_id=w.id AND trim(vt.value)<>'' AND vt.language_code NOT IN (${codes}))
  OR (NOT EXISTS (SELECT 1 FROM vocabulary_translations vt WHERE vt.entry_id=w.id)
    AND ((trim(w.source)<>'' AND w.source_language NOT IN (${codes})) OR (trim(w.translation)<>'' AND w.target_language NOT IN (${codes})))))`;

export function queryVocabularyPage<T>(db: QueryDatabase, selection: VocabularySelection, offset: number): Promise<T[]> {
  const where = selectionWhere(selection);
  const order = orderBy[selection.sort ?? 'due'];
  // A global search result is shown at the top of its dictionary while it is highlighted.
  const priority = selection.highlightId ? 'CASE WHEN w.id=? THEN 0 ELSE 1 END, ' : '';
  const priorityArgs = selection.highlightId ? [selection.highlightId] : [];
  return db.getAllAsync<T>(`SELECT w.*,ve.notebook_id AS vocabulary_notebook_id,ve.tags_json AS vocabulary_tags_json
    ${fromWords} ${where.sql} ORDER BY ${priority}${order} LIMIT ? OFFSET ?`,
  ...where.args, ...priorityArgs, VOCABULARY_PAGE_SIZE, offset);
}

export async function countVocabularyMatches(db: QueryDatabase, selection: VocabularySelection): Promise<number> {
  const where = selectionWhere(selection);
  return (await db.getFirstAsync<{ count: number }>(`SELECT COUNT(*) AS count ${fromWords} ${where.sql}`, ...where.args))?.count ?? 0;
}

export async function vocabularyCounts(db: QueryDatabase, selection: VocabularySelection, includeLegacy = false) {
  const where = selectionWhere(selection);
  const row = await db.getFirstAsync<{ total: number; due: number | null; legacy: number | null }>(
    `SELECT COUNT(*) AS total, SUM(w.learned=0 AND w.next_review<=?) AS due,
      ${includeLegacy ? `SUM(${legacyLanguage})` : '0'} AS legacy ${fromWords} ${where.sql}`, selection.today, ...where.args);
  return { total: row?.total ?? 0, due: row?.due ?? 0, legacy: row?.legacy ?? 0 };
}

export async function listReviewWordIds(db: QueryDatabase, selection: VocabularySelection): Promise<string[]> {
  const where = selectionWhere(selection);
  const rows = await db.getAllAsync<{ id: string }>(`SELECT w.id ${fromWords} ${where.sql} ORDER BY ${orderBy.due}`, ...where.args);
  return rows.map(({ id }) => id);
}
