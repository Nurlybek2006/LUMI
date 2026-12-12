import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { migrations } from '../src/database/migrations.ts';
import { countVocabularyMatches, listReviewWordIds, queryVocabularyPage, vocabularyCounts, VOCABULARY_PAGE_SIZE } from '../src/database/vocabularyQueries.ts';
import { autoLockDelay, shouldAutoLockAfterBackground } from '../src/services/lockPolicy.ts';
import { games, reviewMode, reviewModes } from '../src/utils/gameRegistry.ts';
import { languages, translate, type Language } from '../src/localization/catalog.ts';
import { gameHubKeys } from '../src/localization/gameHubLabels.ts';

const today = '2026-12-12';
const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

function fixture(size: number) {
  const raw = new DatabaseSync(':memory:');
  for (const migration of migrations) raw.exec(migration.sql);
  raw.exec(`INSERT INTO notebooks(id,title,icon,theme_id,created_at,updated_at,type) VALUES
    ('vocabulary','Vocabulary','book','warm','2026-01-01','2026-01-01','vocabulary'),
    ('extra','Extra','book','warm','2026-01-01','2026-01-01','vocabulary');`);
  const word = raw.prepare('INSERT INTO vocabulary_words(id,source,translation,source_language,target_language,favorite,learned,next_review,created_at) VALUES(?,?,?,?,?,?,?,?,?)');
  const entry = raw.prepare('INSERT INTO vocabulary_entries(id,notebook_id,next_review,created_at,updated_at) VALUES(?,?,?,?,?)');
  const translation = raw.prepare('INSERT INTO vocabulary_translations(id,entry_id,language_code,value,display_order) VALUES(?,?,?,?,?)');
  raw.exec('BEGIN');
  for (let i = 0; i < size; i++) {
    const id = `w-${String(i).padStart(5, '0')}`;
    const review = i % 2 === 0 ? today : '2027-01-01';
    word.run(id, i < size - 2 ? `term ${Math.floor(i / 3)}` : 'Сөз', 'base', 'kk', 'en', Number(i % 3 === 0), Number(i % 5 === 0), review, today);
    entry.run(id, i === size - 1 ? 'extra' : i === size - 2 ? null : 'vocabulary', review, today, today);
    translation.run(id + '-ru', id, 'ru', i === size - 2 ? 'АлМа [*]' : 'Яблоко', 0);
    translation.run(id + '-de', id, i === size - 3 ? 'older label' : 'de', 'Cafe\u0301', 1);
    translation.run(id + '-en', id, 'en', 'base', 2);
  }
  raw.exec('COMMIT');
  const db = {
    async getAllAsync<T>(sql: string, ...args: (string | number)[]) { return raw.prepare(sql).all(...args) as T[]; },
    async getFirstAsync<T>(sql: string, ...args: (string | number)[]) { return (raw.prepare(sql).get(...args) ?? null) as T | null; },
  };
  return { raw, db };
}

for (const size of [229, 500, 1500, 5000]) {
  test(`SQLite returns deterministic pages of 50 out of ${size} words`, async () => {
    const { raw, db } = fixture(size);
    try {
      for (const sort of ['due', 'alphabetical', 'newest'] as const) {
        const selection = { today, sort };
        const seen = new Set<string>();
        const count = await countVocabularyMatches(db, selection);
        assert.equal(count, size);
        for (let offset = 0; offset < count; offset += VOCABULARY_PAGE_SIZE) {
          const page = await queryVocabularyPage<{ id: string }>(db, selection, offset);
          assert.equal(page.length, Math.min(50, count - offset));
          for (const { id } of page) { assert.ok(!seen.has(id), id); seen.add(id); }
        }
        assert.equal(seen.size, size);
        assert.deepEqual(await queryVocabularyPage(db, selection, count), []);
      }
    } finally { raw.close(); }
  });
}

test('search and filters use the entire dictionary, including late translations and legacy data', async () => {
  const { raw, db } = fixture(229);
  try {
    const scope = { today, notebookId: 'vocabulary', includeUnassigned: true };
    const late = await queryVocabularyPage<{ id: string }>(db, { ...scope, query: 'аЛмА [*]' }, 0);
    assert.deepEqual(late.map(({ id }) => id), ['w-00227']);
    assert.equal(await countVocabularyMatches(db, { ...scope, query: '[*]' }), 1);
    assert.equal(await countVocabularyMatches(db, { ...scope, query: 'CAFÉ' }), 228);
    assert.equal(await countVocabularyMatches(db, { ...scope, filter: 'legacy' }), 1);
    assert.equal((await vocabularyCounts(db, scope, true)).total, 228);
    assert.equal((await vocabularyCounts(db, scope, true)).legacy, 1);
    assert.equal((await queryVocabularyPage<{ id: string }>(db, { ...scope, highlightId: 'w-00227' }, 0))[0]?.id, 'w-00227');
    assert.equal(await countVocabularyMatches(db, { ...scope, filter: 'favorite', query: 'ЯБЛОКО' }), 76);
    assert.equal(await countVocabularyMatches(db, { ...scope, filter: 'learned' }), 46);
    assert.equal(await countVocabularyMatches(db, { ...scope, filter: 'unlearned' }), 182);
    assert.equal(await countVocabularyMatches(db, { ...scope, filter: 'due' }), 91);
    assert.equal((await queryVocabularyPage(db, { ...scope, includeUnassigned: false, query: 'алма' }, 0)).length, 0);
  } finally { raw.close(); }
});

test('review modes reuse the same words and keep existing review scheduling untouched', async () => {
  const { raw, db } = fixture(229);
  try {
    const before = raw.prepare('SELECT id,learned,repetitions,next_review FROM vocabulary_words ORDER BY id').all();
    const scope = { today, notebookId: 'extra' };
    assert.deepEqual(Object.keys(reviewModes), ['due', 'all', 'favorite', 'unlearned']);
    assert.equal(reviewMode('invalid'), 'due');
    assert.deepEqual(await listReviewWordIds(db, { ...scope, filter: 'all' }), ['w-00228']);
    assert.deepEqual(await listReviewWordIds(db, { ...scope, filter: 'due' }), ['w-00228']);
    assert.deepEqual(await listReviewWordIds(db, { ...scope, filter: 'favorite' }), ['w-00228']);
    assert.deepEqual(await listReviewWordIds(db, { ...scope, filter: 'unlearned' }), ['w-00228']);
    assert.equal((await listReviewWordIds(db, { today, filter: 'all' })).length, 229);
    assert.deepEqual(raw.prepare('SELECT id,learned,repetitions,next_review FROM vocabulary_words ORDER BY id').all(), before);
  } finally { raw.close(); }
});

test('warm resume evaluates the current cached lock settings and keeps PIN checks fail-closed', () => {
  const start = 1_000;
  const policy = { pinConfigured: true, backgroundedAt: start, now: start + 3_000, delayMinutes: autoLockDelay('1') };
  assert.equal(shouldAutoLockAfterBackground(policy), false);
  assert.equal(shouldAutoLockAfterBackground({ ...policy, now: start + 60_000 }), true);
  assert.equal(shouldAutoLockAfterBackground({ ...policy, delayMinutes: 0 }), true);
  assert.equal(shouldAutoLockAfterBackground({ ...policy, delayMinutes: 0, backgroundedAt: null }), false);
  assert.equal(shouldAutoLockAfterBackground({ ...policy, delayMinutes: 0, pinConfigured: false }), false);
  assert.equal(autoLockDelay('invalid'), 1);
  const root = read('app/_layout.tsx');
  assert.doesNotMatch(root, /checkingResume/u);
  assert.match(root, /opacity: locked \? 0 : 1/u);
  const lifecycle = root.slice(root.indexOf("const subscription = AppState.addEventListener"), root.indexOf("const authBusy"));
  assert.doesNotMatch(lifecycle, /await|hasPin\(|readSetting\(|SplashScreen/u);
  assert.match(lifecycle, /isExternalActivityInProgress/u);
});

test('the two Games routes are localized and recognition loads only on request', () => {
  assert.deepEqual(games.map((entry) => entry.id), ['voice', 'flashcards']);
  for (const language of Object.keys(languages) as Language[]) {
    for (const key of gameHubKeys) assert.ok(translate(language, key).trim(), `${language} ${key}`);
  }
  assert.match(read('app/(tabs)/games/index.tsx'), /flexDirection: 'row'[\s\S]+aspectRatio: 1/u);
  const vocabulary = read('app/(tabs)/vocabulary.tsx');
  assert.doesNotMatch(vocabulary, /listWords\(|quickAdd|uiReadyToReview/u);
  assert.match(vocabulary, /onEndReached[\s\S]+windowSize=/u);
  assert.match(read('src/services/voiceRecognition.ts'), /isAvailable: \(\) => getNativeRecognition\(/u);
  assert.match(read('app/(tabs)/games/voice-play.tsx'), /lazy\(\(\) => import/u);
});
