import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrations } from '../src/database/migrations.ts';
import { saveVoiceVocabularyResult } from '../src/database/voiceVocabulary.ts';
import { translate, languages } from '../src/localization/catalog.ts';
import { normalizeVocabularyTranslations, type VocabularyWordLike } from '../src/utils/vocabulary.ts';
import {
  availableVocabularyLanguages, isValidVocabularyLanguageOrder, normalizeLegacyTranslationCodes,
  normalizeVocabularyLanguage, vocabularyLanguageCodes, vocabularyLanguageName,
} from '../src/utils/vocabularyLanguages.ts';
import { beginVoiceRecognition, type VoiceRecognitionFailure } from '../src/utils/voiceRecognition.ts';
import {
  availableVoiceAnswerLanguages, completedVoiceResult, createVoiceSession, isCorrectSpokenAnswer, primaryVocabularyLanguage,
  recordVoiceRound, speechLocales, translationVariants, voiceQuestionPools, voiceScore,
} from '../src/utils/voiceVocabulary.ts';

function word(id: string, values: readonly [string, string][]): VocabularyWordLike {
  const [first, second] = values;
  return {
    id, source: first?.[1] ?? '', sourceLanguage: first?.[0] ?? '',
    translation: second?.[1] ?? '', targetLanguage: second?.[0] ?? '',
    translations: values.map(([languageCode, value], displayOrder) => ({ id: id + displayOrder, languageCode, value, displayOrder })),
  };
}
const words = [
  word('apple', [['en', 'apple'], ['kk', 'алма'], ['ru', 'яблоко'], ['de', 'Apfel']]),
  word('water', [['ru', 'вода'], ['kk', 'су'], ['en', '  ']]),
  word('book', [['kk', 'кітап'], ['en', 'book / volume']]),
  word('milk', [['ru', 'молоко'], ['en', 'milk']]),
  word('house', [['kk', ''], ['en', 'house']]),
  word('missing', [['kk', 'жоқ'], ['en', '// !']]),
];

test('primary follows notebook configuration, not a word’s translation order', () => {
  assert.equal(primaryVocabularyLanguage(['русский', 'kk', 'en']), 'ru');
  assert.equal(primaryVocabularyLanguage(['kk', 'ru', 'en']), 'kk');
  assert.equal(primaryVocabularyLanguage(['family dialect', 'en']), undefined);
  assert.equal(primaryVocabularyLanguage([]), undefined);
});

test('Kazakh-first vocabulary offers playable languages and excludes missing translations or questions', () => {
  const pools = voiceQuestionPools(words, ['kk', 'ru', 'en']);
  assert.deepEqual(availableVoiceAnswerLanguages(pools), ['ru', 'en']);
  assert.deepEqual(pools.ru.map((question) => question.prompt), ['алма', 'су']);
  assert.deepEqual(pools.en, [{ prompt: 'алма', expected: ['apple'] }, { prompt: 'кітап', expected: ['book', 'volume'] }]);
  assert.deepEqual(availableVoiceAnswerLanguages(voiceQuestionPools([words[1]!], ['kk', 'ru', 'en'])), ['ru']);
});

test('Russian-first vocabulary offers English only and German-first can offer both', () => {
  const russian = voiceQuestionPools(words, ['ru', 'kk', 'en']);
  assert.deepEqual(availableVoiceAnswerLanguages(russian), ['en']);
  assert.deepEqual(russian.en.map((question) => question.prompt), ['яблоко', 'молоко']);
  assert.deepEqual(availableVoiceAnswerLanguages(voiceQuestionPools(words, ['de', 'kk'])), ['ru', 'en']);
  assert.deepEqual(availableVoiceAnswerLanguages(voiceQuestionPools(words, ['en', 'ru'])), ['ru']);
});

test('picker has 40 native names, excludes selected languages, and validates saved order', () => {
  assert.equal(vocabularyLanguageCodes.length, 40);
  assert.equal(vocabularyLanguageName('ky'), 'Кыргызча');
  assert.ok(vocabularyLanguageCodes.every((code) => vocabularyLanguageName(code) !== code));
  assert.ok(!availableVocabularyLanguages(['ru', 'English']).some((code) => code === 'ru' || code === 'en'));
  assert.ok(isValidVocabularyLanguageOrder(['ky', 'ru']));
  assert.ok(!isValidVocabularyLanguageOrder(['ky', 'ky']));
  assert.ok(!isValidVocabularyLanguageOrder(['ru']));
  assert.ok(!isValidVocabularyLanguageOrder(['kg', 'ru']));
  assert.ok(!isValidVocabularyLanguageOrder(['english', 'ru']));
  assert.throws(() => normalizeVocabularyTranslations([{ languageCode: 'custom', value: 'word' }, { languageCode: 'en', value: 'term' }]));
  assert.equal(normalizeVocabularyTranslations([{ languageCode: 'custom', value: 'word' }, { languageCode: 'en', value: 'term' }], new Set(['custom']))[0]?.languageCode, 'custom');
  assert.equal(translate('ru', 'games'), 'Игры');
  assert.equal(translate('kk', 'games'), 'Ойындар');
  for (const locale of Object.keys(languages) as (keyof typeof languages)[]) assert.ok(translate(locale, 'games'));
});

test('recognizable legacy aliases normalize and conflicts retain every translation', () => {
  const aliases = {
    ' русский ': 'ru', 'орыс тілі': 'ru', english: 'en', ағылшын: 'en', қазақша: 'kk', 'неміс тілі': 'de', kg: 'ky', 'EN_us': 'en',
  };
  for (const [alias, code] of Object.entries(aliases)) assert.equal(normalizeVocabularyLanguage(alias), code);
  assert.equal(normalizeVocabularyLanguage('family dialect'), undefined);
  const translations = normalizeLegacyTranslationCodes([
    { languageCode: 'русский', value: 'first' }, { languageCode: 'ru', value: 'second' },
    { languageCode: 'family dialect', value: 'third' }, { languageCode: 'English', value: 'fourth' },
  ]);
  assert.deepEqual(translations.map(({ languageCode }) => languageCode), ['русский', 'ru', 'family dialect', 'en']);
  assert.deepEqual(translations.map(({ value }) => value), ['first', 'second', 'third', 'fourth']);
});

test('answers use exact normalized variants without accepting partial or unrelated words', () => {
  const expected = translationVariants(' hardly / barely / in any case /  ! ');
  assert.deepEqual(expected, ['hardly', 'barely', 'in any case']);
  for (const answer of [' HARDLY! ', 'Barely.', ' In    any–case. ']) assert.ok(isCorrectSpokenAnswer(answer, expected));
  for (const answer of ['hard', 'I barely', 'any case', 'hardly or barely', '']) assert.ok(!isCorrectSpokenAnswer(answer, expected));
  assert.ok(isCorrectSpokenAnswer(' «ЯБЛОКО». ', ['яблоко']));
  assert.ok(isCorrectSpokenAnswer('I don’t.', ["I don't"]));
  assert.ok(!isCorrectSpokenAnswer('were', ["we’re"]));
});

test('sessions use unique prompts, cap at ten, and count each round once', async () => {
  const pools = voiceQuestionPools([...words, word('apple2', [['kk', 'Алма'], ['en', 'a fruit']])], ['kk', 'ru', 'en']);
  assert.deepEqual(pools.en[0]?.expected, ['apple', 'a fruit']);
  const large = Array.from({ length: 12 }, (_, index) => ({ prompt: `question ${index}`, expected: [`answer ${index}`] }));
  assert.equal(createVoiceSession('big', 'en', large)?.questions.length, 10);
  assert.equal(createVoiceSession('empty', 'ru', []), null);
  const session = createVoiceSession('s1', 'en', pools.en, () => 0.99)!;
  const firstRound = recordVoiceRound(session, 0, 'APPLE!');
  assert.equal(recordVoiceRound(firstRound, 0, 'WRONG'), firstRound);
  assert.equal(completedVoiceResult(firstRound, ''), null);
  const completed = recordVoiceRound(firstRound, 1, null);
  assert.equal(voiceScore(completed), 1);
  const date = '2026-12-12T10:00:00.000Z';
  const result = completedVoiceResult(completed, date);
  assert.deepEqual(result, { id: 's1', completedAt: date, answerLanguage: 'en', totalQuestions: 2, correctAnswers: 1, accuracy: 50 });
  assert.ok(result);
  const db = new DatabaseSync(':memory:');
  try {
    for (const migration of migrations) db.exec(migration.sql);
    const resultDb = { async runAsync(sql: string, ...params: (string | number)[]) { return db.prepare(sql).run(...params); } };
    await saveVoiceVocabularyResult(resultDb, result);
    await saveVoiceVocabularyResult(resultDb, result);
    assert.deepEqual(db.prepare('SELECT completed_at,answer_language,total_questions,correct_answers,accuracy FROM voice_vocabulary_results').all().map(Object.values),
      [[date, 'en', 2, 1, 50]]);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM vocabulary_reviews').get()?.count, 0);
  } finally { db.close(); }
});

test('speech errors and permission denial never start recognition and a later tap can retry', async () => {
  const calls: string[] = [];
  const failures: VoiceRecognitionFailure[] = [];
  let available = false;
  let permit = false;
  let startFails = false;
  const port = {
    async isAvailable() { return available; },
    async requestPermission() { calls.push('permission'); return permit; },
    async start(token: string, locale: string) { calls.push(token, locale); if (startFails) throw new Error('native service failed'); },
  };
  const tap = (token: string, locale: string) => beginVoiceRecognition(port, token, locale, () => true, (failure) => failures.push(failure));
  await tap('1', speechLocales.en);
  assert.deepEqual(calls, []);
  available = true;
  await tap('2', speechLocales.ru);
  assert.deepEqual(calls, ['permission']);
  permit = true;
  startFails = true;
  await tap('3', speechLocales.ru);
  startFails = false;
  await tap('4', speechLocales.en);
  assert.deepEqual(failures, ['offlineUnavailable', 'permissionDenied', 'recognitionFailed']);
  assert.deepEqual(calls, ['permission', 'permission', '3', 'ru-RU', 'permission', '4', 'en-US']);
});

test('leaving while microphone permission is pending prevents late capture', async () => {
  let finishPermission: (allowed: boolean) => void = () => {};
  const permission = new Promise<boolean>((resolve) => { finishPermission = resolve; });
  let active = true;
  const pending = beginVoiceRecognition({
    async isAvailable() { return true; },
    requestPermission: () => permission,
    async start() { assert.fail('stale attempt started'); },
  }, 'leaving', speechLocales.en, () => active, () => assert.fail('stale attempt failed'));
  await Promise.resolve();
  active = false;
  finishPermission(true);
  await pending;
});
