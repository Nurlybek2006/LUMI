import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrateDatabase, migrations } from '../src/database/migrations.ts';
import { normalizeBackupData, replaceBackupTables, validateBackupData, type BackupData, type BackupDatabase } from '../src/services/backupData.ts';
import { searchAll } from '../src/database/search.ts';
import { normalizeStoredVocabulary } from '../src/database/vocabularyLanguages.ts';

const timestamp = '2025-06-01T12:00:00.000Z';

function backupData(): BackupData {
  return {
    schemaVersion: 2,
    tables: {
      notebooks: [{ id: 'restored-book', title: 'Restored notebook', type: 'general', icon: 'book-open', theme_id: 'warm', sort_order: 0, created_at: timestamp, updated_at: timestamp }],
      entries: [{ id: 'restored-entry', notebook_id: 'restored-book', entry_date: '2025-06-01', title: 'Restored entry', content: 'Restored content', blocks_json: '[]', mood: null, tags_json: '[]', created_at: timestamp, updated_at: timestamp }],
      entry_blocks: [], media_assets: [], notebook_pages: [], notebook_page_media: [], tasks: [], vocabulary_words: [], vocabulary_entries: [], vocabulary_translations: [], vocabulary_notebook_languages: [], vocabulary_reviews: [], app_settings: [{ key: 'onboarding_complete', value: 'false' }], activity_events: []
    }
  };
}

function createDatabase(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON;');
  for (const migration of migrations) db.exec(migration.sql);
  return db;
}

function backupDb(db: DatabaseSync): BackupDatabase {
  return {
    async withTransactionAsync(task) {
      db.exec('BEGIN');
      try { await task(); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    async execAsync(sql: string) { db.exec(sql); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
    async getAllAsync<T>(sql: string) { return db.prepare(sql).all() as T[]; }
  };
}

test('backup restoration keeps notebook covers, long titles, page IDs and reading positions', async () => {
  const db = createDatabase();
  try {
    const data = backupData();
    const title = 'Маңызды мұрағаттың ұзын атауы';
    const book = data.tables.notebooks[0]!;
    Object.assign(book, { title, cover_color_id: 'silver', cover_icon_id: 'none' });
    const page = { id: 'saved-page', notebook_id: book.id, title: 'Page', content: 'Saved', blocks_json: '[]',
      sort_order: 0, created_at: timestamp, updated_at: timestamp };
    const bookmark = JSON.stringify({ pageId: page.id, index: 0 });
    data.tables.notebook_pages = [page];
    data.tables.app_settings.push({ key: `reading:${book.id}`, value: bookmark });
    await replaceBackupTables(backupDb(db), data);
    const read = () => ({ ...db.prepare('SELECT title,cover_color_id,cover_icon_id FROM notebooks').get() });
    assert.deepEqual(read(), { title, cover_color_id: 'silver', cover_icon_id: 'none' });
    assert.equal(db.prepare('SELECT id FROM notebook_pages').get()?.id, page.id);
    assert.equal(db.prepare("SELECT value FROM app_settings WHERE key='reading:restored-book'").get()?.value, bookmark);
    Object.assign(book, { cover_color_id: '#abcdef', cover_icon_id: '../not-an-icon' });
    await replaceBackupTables(backupDb(db), data);
    assert.deepEqual(read(), { title, cover_color_id: 'brown', cover_icon_id: 'dot' });
  } finally { db.close(); }
});

test('backup table validation rejects broken relationships and restoration replaces data atomically', async () => {
  const db = createDatabase();
  try {
    db.prepare('INSERT INTO notebooks(id,title,icon,theme_id,sort_order,created_at,updated_at,type) VALUES(?,?,?,?,?,?,?,?)').run('old-book', 'Old', 'book', 'warm', 0, timestamp, timestamp, 'journal');
    db.prepare('INSERT INTO entries(id,notebook_id,entry_date,title,content,blocks_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('old-entry', 'old-book', '2025-05-01', 'Old', 'Keep until commit', '[]', '[]', timestamp, timestamp);

    const data = backupData();
    assert.equal(validateBackupData(data), true);
    await replaceBackupTables(backupDb(db), data);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM notebooks').get()?.count, 1);
    assert.equal(db.prepare('SELECT id FROM entries').get()?.id, 'restored-entry');
    assert.equal(db.prepare("SELECT value FROM app_settings WHERE key='onboarding_complete'").get()?.value, 'true');

    const invalid = backupData();
    invalid.tables.entries = [
      ...invalid.tables.entries,
      { ...invalid.tables.entries[0]!, id: 'duplicate-date-entry' }
    ];
    assert.equal(validateBackupData(invalid), true);
    await assert.rejects(replaceBackupTables(backupDb(db), invalid));
    assert.equal(db.prepare('SELECT id FROM entries').get()?.id, 'restored-entry');
  } finally { db.close(); }
});

test('legacy schema version 1 backups normalize with safe ID-based notebook types', () => {
  const modern = backupData();
  const legacyTables = { ...modern.tables } as Record<string, unknown>;
  for (const name of ['notebook_pages', 'notebook_page_media', 'vocabulary_entries', 'vocabulary_translations', 'vocabulary_notebook_languages']) delete legacyTables[name];
  legacyTables.notebooks = [
    { id: 'diary', title: 'Renamed by user', icon: 'book', theme_id: 'classic', sort_order: 0, created_at: timestamp, updated_at: timestamp },
    { id: 'custom-diary-name', title: 'My Diary', icon: 'book', theme_id: 'warm', sort_order: 1, created_at: timestamp, updated_at: timestamp }
  ];
  legacyTables.entries = [];
  const legacy = { schemaVersion: 1, tables: legacyTables };
  assert.equal(validateBackupData(legacy), true);
  const normalized = normalizeBackupData(legacy);
  assert.equal(normalized?.tables.notebooks[0]?.type, 'journal');
  assert.equal(normalized?.tables.notebooks[1]?.type, 'general');
});

test('vocabulary backup restoration preserves order, translation variants, and unknown labels', async () => {
  const db = createDatabase();
  try {
    const data = backupData();
    data.tables.notebooks[0] = { ...data.tables.notebooks[0], id: 'vocabulary', type: 'vocabulary' };
    data.tables.entries = [];
    const word = {
      id: 'word', source: 'Apfel', translation: 'яблоко', source_language: 'неміс тілі', target_language: 'русский',
      example: '', example_translation: '', notes: '', favorite: 1, learned: 0, repetitions: 2, next_review: '2025-06-01', created_at: timestamp,
    };
    data.tables.vocabulary_words = [word];
    data.tables.vocabulary_entries = [{
      id: word.id, notebook_id: 'vocabulary', example: '', example_translation: '', notes: '',
      favorite: 1, learned: 0, repetitions: 2, next_review: word.next_review, created_at: timestamp, updated_at: timestamp,
    }];
    data.tables.vocabulary_translations = [
      ['de-id', 'неміс тілі', 'Apfel'], ['ru-id', 'русский', 'яблоко'], ['ru-alt', 'ru', 'яблочко'], ['other-id', 'family dialect', 'preserved'],
    ].map(([id, language_code, value], display_order) => ({ id, entry_id: word.id, language_code, value, display_order }));
    data.tables.vocabulary_notebook_languages = ['неміс тілі', 'орыс тілі', 'ru', 'family dialect', 'english']
      .map((language_code, display_order) => ({ notebook_id: 'vocabulary', language_code, display_order }));
    await replaceBackupTables(backupDb(db), data);
    const order = () => db.prepare('SELECT language_code FROM vocabulary_notebook_languages ORDER BY display_order').all().map((row) => row.language_code);
    const translations = () => db.prepare('SELECT id,language_code,value FROM vocabulary_translations ORDER BY display_order').all();
    assert.deepEqual(order(), ['de', 'ru', 'family dialect', 'en']);
    assert.deepEqual(translations().map(Object.values), [
      ['de-id', 'de', 'Apfel'], ['ru-id', 'русский', 'яблоко'], ['ru-alt', 'ru', 'яблочко'], ['other-id', 'family dialect', 'preserved'],
    ]);
    const before = translations();
    await backupDb(db).withTransactionAsync(() => normalizeStoredVocabulary(backupDb(db)));
    assert.deepEqual(translations(), before);
    assert.deepEqual(order(), ['de', 'ru', 'family dialect', 'en']);
    assert.equal(db.prepare('SELECT repetitions FROM vocabulary_words').get()?.repetitions, 2);
  } finally { db.close(); }
});

test('schema 1 vocabulary restores both values even when the old pair shared a language label', async () => {
  const db = createDatabase();
  try {
    const data = backupData();
    data.tables.entries = [];
    data.tables.notebooks[0] = { ...data.tables.notebooks[0], id: 'vocabulary', type: 'vocabulary' };
    data.tables.vocabulary_words = [{
      id: 'word', source: 'book', translation: 'volume', source_language: 'english', target_language: 'english',
      example: '', example_translation: '', notes: '', favorite: 0, learned: 0, repetitions: 0, next_review: '2025-06-01', created_at: timestamp,
    }];
    const legacy = { schemaVersion: 1, tables: { ...data.tables } as Record<string, unknown> };
    for (const name of ['notebook_pages', 'notebook_page_media', 'vocabulary_entries', 'vocabulary_translations', 'vocabulary_notebook_languages']) delete legacy.tables[name];
    const normalized = normalizeBackupData(legacy);
    assert.ok(normalized && validateBackupData(legacy));
    await replaceBackupTables(backupDb(db), normalized);
    const restored = db.prepare('SELECT language_code,value FROM vocabulary_translations ORDER BY display_order').all().map(Object.values);
    assert.deepEqual(restored, [['en', 'book'], ['english', 'volume']]);
    assert.equal(db.prepare('SELECT notebook_id FROM vocabulary_entries').get()?.notebook_id, 'vocabulary');
  } finally { db.close(); }
});

test('a version 8 database normalizes legacy vocabulary on upgrade and retains the question language after restart', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const migration of migrations.filter(({ version }) => version <= 8)) db.exec(migration.sql);
    db.exec("PRAGMA user_version = 8; INSERT INTO app_settings VALUES('defaults_seeded','true');");
    db.prepare("INSERT INTO notebooks(id,title,icon,theme_id,created_at,updated_at,type) VALUES('vocabulary','Words','book','warm',?,?,'vocabulary')").run(timestamp, timestamp);
    db.exec("INSERT INTO vocabulary_notebook_languages VALUES('vocabulary','орыс тілі',0),('vocabulary','english',1);");
    db.prepare("INSERT INTO vocabulary_words(id,source,translation,source_language,target_language,next_review,created_at) VALUES('old','друг','friend','русский','english','2025-06-01',?)").run(timestamp);
    const adapter = {
      ...backupDb(db),
      async getFirstAsync<T>(sql: string) { return db.prepare(sql).get() as T | undefined ?? null; },
    } as unknown as Parameters<typeof migrateDatabase>[0];
    await migrateDatabase(adapter);
    await migrateDatabase(adapter);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, migrations.at(-1)?.version);
    assert.deepEqual(db.prepare('SELECT language_code FROM vocabulary_notebook_languages ORDER BY display_order').all().map(Object.values), [['ru'], ['en']]);
    assert.deepEqual(db.prepare('SELECT language_code,value FROM vocabulary_translations ORDER BY display_order').all().map(Object.values), [['ru', 'друг'], ['en', 'friend']]);
  } finally { db.close(); }
});

test('global SQL fallback search returns notebook, journal, task and vocabulary matches', async () => {
  const db = createDatabase();
  try {
    db.prepare("INSERT INTO app_settings(key,value) VALUES('fts5_available','false')").run();
    db.prepare('INSERT INTO notebooks(id,title,icon,theme_id,sort_order,created_at,updated_at,type) VALUES(?,?,?,?,?,?,?,?)').run('book', 'Tranquil ideas', 'book', 'warm', 0, timestamp, timestamp, 'journal');
    db.prepare('INSERT INTO entries(id,notebook_id,entry_date,title,content,blocks_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('entry', 'book', '2025-06-01', 'A quiet day', 'A tranquil evening', '[]', '[]', timestamp, timestamp);
    db.prepare('INSERT INTO tasks(id,task_date,title,created_at) VALUES(?,?,?,?)').run('task', '2025-06-01', 'Read tranquil notes', timestamp);
    db.prepare('INSERT INTO vocabulary_words(id,source,translation,next_review,created_at) VALUES(?,?,?,?,?)').run('word', 'tranquil', 'тыныш', '2025-06-01', timestamp);
    const adapter = {
      async getFirstAsync<T>(sql: string, ...params: string[]) { return db.prepare(sql).get(...params) as T | undefined ?? null; },
      async getAllAsync<T>(sql: string, ...params: string[]) { return db.prepare(sql).all(...params) as T[]; }
    } as unknown as Parameters<typeof searchAll>[0];

    const matches = await searchAll(adapter, 'tranquil');
    assert.deepEqual(new Set(matches.map((match) => match.kind)), new Set(['notebook', 'entry', 'task', 'word']));
    assert.deepEqual(await searchAll(adapter, '   '), []);
  } finally { db.close(); }
});
