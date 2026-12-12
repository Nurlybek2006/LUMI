import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flashcardFaces, matchesVocabularySearch, parseBulkVocabulary, vocabularyLines, type VocabularyWordLike } from '../src/utils/vocabulary.ts';
import { revealOffset, sheetHeight } from '../src/utils/keyboardInset.ts';

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** An entry as listWords returns it: legacy columns mirror the first two translations. */
function entry(values: [string, string][], order?: number[]): VocabularyWordLike {
  const translations = values.map(([languageCode, value], index) => ({ id: `w1:${languageCode}`, languageCode, value, displayOrder: order?.[index] ?? index }));
  return { id: 'w1', source: values[0]![1], translation: values[1]?.[1] ?? '', sourceLanguage: values[0]![0], targetLanguage: values[1]?.[0] ?? '', translations };
}
const values = (word: VocabularyWordLike) => vocabularyLines(word).map((line) => `${line.languageCode}:${line.value}`);

test('vocabulary card lines: two, three, five and more than five languages are all shown', () => {
  assert.deepEqual(values(entry([['kk', 'Алма'], ['ru', 'Яблоко']])), ['kk:Алма', 'ru:Яблоко']);
  assert.deepEqual(values(entry([['kk', 'Алма'], ['ru', 'Яблоко'], ['en', 'Apple']])), ['kk:Алма', 'ru:Яблоко', 'en:Apple']);
  const five = entry([['kk', 'Алма'], ['ru', 'Яблоко'], ['en', 'Apple'], ['tr', 'Elma'], ['de', 'Apfel']]);
  assert.equal(vocabularyLines(five).length, 5);
  const eight = entry([['kk', 'Алма'], ['ru', 'Яблоко'], ['en', 'Apple'], ['tr', 'Elma'], ['de', 'Apfel'], ['fr', 'Pomme'], ['es', 'Manzana'], ['it', 'Mela']]);
  assert.deepEqual(vocabularyLines(eight).map((line) => line.value), ['Алма', 'Яблоко', 'Apple', 'Elma', 'Apfel', 'Pomme', 'Manzana', 'Mela']);
});

test('vocabulary card lines follow display_order, skip missing values and never repeat the source', () => {
  // Stored order wins over array order.
  assert.deepEqual(values(entry([['en', 'Apple'], ['kk', 'Алма'], ['ru', 'Яблоко']], [2, 0, 1])), ['kk:Алма', 'ru:Яблоко', 'en:Apple']);
  // A missing optional translation is not rendered as an empty row.
  assert.deepEqual(values(entry([['kk', 'Алма'], ['ru', '  '], ['en', 'Apple']])), ['kk:Алма', 'en:Apple']);
  // The same language and text stored twice is shown once.
  const repeated = entry([['kk', 'Алма'], ['ru', 'Яблоко']]);
  repeated.translations = [...repeated.translations!, { id: 'dup', languageCode: 'KK', value: 'алма ', displayOrder: 5 }];
  assert.deepEqual(values(repeated), ['kk:Алма', 'ru:Яблоко']);
  // Entries saved before multilingual support fall back to the legacy pair.
  const legacy: VocabularyWordLike = { id: 'old', source: 'book', translation: 'кітап', sourceLanguage: 'en', targetLanguage: 'kk', translations: [] };
  assert.deepEqual(values(legacy), ['en:book', 'kk:кітап']);
});

test('vocabulary card lines keep long words and phrases intact', () => {
  const phrase = 'Білім беру жүйесін жаңғырту — ұзақ мерзімді мемлекеттік бағдарлама';
  const lines = vocabularyLines(entry([['kk', phrase], ['ru', 'Модернизация системы образования — долгосрочная государственная программа'], ['en', 'Modernising the education system']]));
  assert.equal(lines[0]?.value, phrase);
  assert.equal(lines.length, 3);
});

test('flashcard back shows every translation except the question language', () => {
  const faces = flashcardFaces(entry([['kk', 'Тек'], ['ru', 'Только'], ['en', 'Only']]));
  assert.equal(faces.front.value, 'Тек');
  assert.deepEqual(faces.back.map((line) => `${line.languageCode}:${line.value}`), ['ru:Только', 'en:Only']);
  const many = flashcardFaces(entry(['kk', 'ru', 'en', 'tr', 'de', 'fr', 'es', 'it', 'pl', 'uz', 'ky'].map((code) => [code, `${code}-word`] as [string, string])));
  assert.equal(many.back.length, 10);
  assert.ok(!many.back.some((line) => line.languageCode === 'kk'));
  const two = flashcardFaces(entry([['kk', 'Кітап'], ['ru', 'Книга']]));
  assert.deepEqual(two.back.map((line) => line.value), ['Книга']);
});

test('search matches any translation, ignoring case in Cyrillic and Kazakh letters', () => {
  const word = entry([['kk', 'Алма'], ['ru', 'Яблоко'], ['en', 'Apple'], ['tr', 'Elma']]);
  for (const query of ['алма', 'АЛМА', 'яблок', 'APPLE', 'elma', '  Ябл  ', '']) assert.ok(matchesVocabularySearch(word, query), query);
  assert.ok(matchesVocabularySearch(entry([['kk', 'Өнер'], ['en', 'Art']]), 'өнер'));
  assert.ok(!matchesVocabularySearch(word, 'кітап'));
  // LIKE wildcards are plain text now.
  assert.ok(!matchesVocabularySearch(word, '%'));
});

test('bulk import parses three and five columns in configured order and reports bad rows', () => {
  const three = parseBulkVocabulary('Алма | Яблоко | Apple\n\nБілім беру | Обучение | Education\nКітап | Книга | Book', ['kk', 'ru', 'en']);
  assert.equal(three.length, 3);
  assert.ok(three.every((row) => !row.error));
  assert.deepEqual(three[1]?.values, ['Білім беру', 'Обучение', 'Education']);
  assert.equal(three[1]?.line, 3);
  const five = parseBulkVocabulary('Алма | Яблоко | Apple | Elma | Apfel', ['kk', 'ru', 'en', 'tr', 'de']);
  assert.deepEqual(five[0]?.values, ['Алма', 'Яблоко', 'Apple', 'Elma', 'Apfel']);
  const bad = parseBulkVocabulary('Алма | Яблоко\nКітап | | Book\nСу | Вода | Water | extra', ['kk', 'ru', 'en']);
  assert.ok(bad.every((row) => row.error), 'missing, empty and extra columns are errors, never silently dropped');
  const big = parseBulkVocabulary(Array.from({ length: 500 }, (_, index) => `сөз${index} | слово${index} | word${index}`).join('\n'), ['kk', 'ru', 'en']);
  assert.equal(big.length, 500);
  assert.ok(big.every((row) => !row.error));
});

test('bulk import is atomic and saving a word keeps its review schedule', () => {
  const repository = file('src/database/repository.ts');
  const vocabulary = file('app/(tabs)/vocabulary.tsx');
  assert.match(repository, /export async function saveMultilingualWords[\s\S]*?inputs\.map\(prepareMultilingualWord\)[\s\S]*?withTransactionAsync/u);
  assert.match(vocabulary, /await saveMultilingualWords\(db, bulkRows\.map/u);
  // The upsert never touches repetitions or next_review of an existing entry.
  const upsert = /INSERT INTO vocabulary_words\(id,source[\s\S]*?ON CONFLICT\(id\) DO UPDATE SET ([\s\S]*?)`/u.exec(repository)?.[1] ?? '';
  assert.ok(upsert.includes('learned=excluded.learned'));
  assert.ok(!/repetitions|next_review/u.test(upsert));
  // Review scheduling is unchanged.
  const review = file('src/components/VocabularyReview.tsx');
  assert.match(review, /nextReview\(localDate\(\), card\.repetitions, remembered\)/u);
  assert.match(review, /reviewWord\(db, card, remembered, schedule\.date, schedule\.repetitions\)/u);
});

test('vocabulary UI renders every translation, without expand controls, and flashcards use the same source', () => {
  const vocabulary = file('app/(tabs)/vocabulary.tsx');
  const review = file('src/components/VocabularyReview.tsx');
  assert.match(vocabulary, /vocabularyLines\(word\)/u);
  assert.doesNotMatch(vocabulary, /expandedWord|uiView'|uiHide'|\.slice\(2\)/u);
  assert.match(vocabulary, /<FlatList/u);
  assert.match(vocabulary, /const WordCard = memo\(/u);
  assert.match(review, /flashcardFaces\(card\)/u);
  assert.match(review, /faces\.back\.map/u);
  assert.doesNotMatch(review, /showBack \? card\.translation/u);
});

test('vocabulary word and bulk forms are tall keyboard-aware sheets with reachable actions', () => {
  const vocabulary = file('app/(tabs)/vocabulary.tsx');
  assert.match(vocabulary, /<KeyboardSheet visible=\{modal\} size="tall"[^\n]*onClose=\{closeWord\}/u);
  assert.match(vocabulary, /<KeyboardSheet visible=\{bulkModal\} size="tall"[^\n]*onClose=\{closeBulk\}/u);
  assert.match(vocabulary, /footer=\{<><PrimaryButton secondary title=\{t\('cancel'\)\} onPress=\{closeWord\}/u);
  assert.match(vocabulary, /discard === 'bulk'/u);
  assert.doesNotMatch(vocabulary, /<LumiDialog visible=\{modal|<LumiDialog visible=\{bulkModal/u);
  const sheet = file('src/components/KeyboardSheet.tsx');
  assert.match(sheet, /TextInput\.State\.currentlyFocusedInput\(\)/u);
});

test('keyboard sheet: tall size and revealing the focused field', () => {
  assert.equal(sheetHeight(800, 0, 24), 576);
  assert.equal(sheetHeight(800, 0, 24, 0.9), 720);
  assert.equal(sheetHeight(800, 300, 24, 0.9), 464, 'with the keyboard open the sheet uses all space above it');
  assert.equal(sheetHeight(520, 0, 24, 0.9), 468, 'never taller than the screen allows');
  assert.equal(revealOffset({ y: 100, height: 50 }, { offset: 0, height: 300 }), null);
  assert.equal(revealOffset({ y: 400, height: 50 }, { offset: 0, height: 300 }), 166);
  assert.equal(revealOffset({ y: 40, height: 50 }, { offset: 120, height: 300 }), 24);
  assert.equal(revealOffset({ y: 400, height: 500 }, { offset: 0, height: 300 }), 384, 'a field taller than the viewport is aligned to its top');
  assert.equal(revealOffset({ y: 10, height: 10 }, { offset: 0, height: 0 }), null);
});
