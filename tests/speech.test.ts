import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { createSpeechPlayback, type SpeechIssue } from '../src/services/speechPlayback.ts';
import type { EntryBlock } from '../src/types/models.ts';
import { chooseSpeechVoice, chunkSpeech, extractPageSpeech, pronunciationText, speechLanguage } from '../src/utils/speechText.ts';
import { flashcardFaces, vocabularyLines } from '../src/utils/vocabulary.ts';

const voiceRu = { identifier: 'ru-local', language: 'ru-RU' };
const voiceEn = { identifier: 'us-local', language: 'en-US' };
const voiceGb = { identifier: 'gb-local', language: 'en-GB', quality: 'Enhanced' };
const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
type Backend = Parameters<typeof createSpeechPlayback>[0];

function makePlayback(override: Partial<Backend> = {}) {
  const utterances: { text: string; options: Parameters<Backend['speak']>[1] }[] = [];
  const issues: SpeechIssue[] = [];
  const events: string[] = [];
  const playback = createSpeechPlayback({
    maxSpeechInputLength: 32,
    getAvailableVoicesAsync: async () => [voiceRu, voiceEn, voiceGb],
    stop: async () => { events.push('stop'); },
    speak: (text, options) => { events.push(text); utterances.push({ text, options }); },
    ...override,
  });
  const request = (owner: object, key: string, text: string, language: 'ru' | 'en' = 'en') => playback.toggle({ owner, key, text, language, onIssue: (issue) => issues.push(issue) });
  return { playback, utterances, issues, events, request };
}

test('speech maps actual Russian and English codes and selects only compatible voices', () => {
  assert.deepEqual(['ru', 'RU_ru', 'ru-KZ', 'en', 'en-GB', 'kk', 'kk-KZ', 'uk', 'english', 'ru-'].map(speechLanguage), ['ru', 'ru', 'ru', 'en', 'en', null, null, null, null, null]);
  assert.equal(chooseSpeechVoice('ru', [voiceGb, voiceRu, voiceEn]), voiceRu);
  assert.equal(chooseSpeechVoice('en', [voiceGb, voiceRu, voiceEn]), voiceEn);
  assert.equal(chooseSpeechVoice('en', [voiceRu, voiceGb]), voiceGb);
  assert.equal(chooseSpeechVoice('ru', [voiceGb, voiceEn]), undefined);
});

test('missing voice is shown and spoken playback never falls through to another language', async () => {
  const { playback, issues, request, utterances } = makePlayback({ getAvailableVoicesAsync: async () => [voiceEn] });
  const owner = {};
  await playback.refreshVoices();
  assert.equal(playback.buttonState(owner, 'ru', 'ru'), 'unavailable');
  await request(owner, 'ru', 'много', 'ru');
  assert.deepEqual(issues, ['unavailable']);
  assert.equal(utterances.length, 0);
  assert.equal(playback.buttonState(owner, 'ru', 'ru'), 'unavailable');
});

test('vocabulary and review keep every row in order and each supported row sends only its text', async () => {
  const word = { id: 'one', source: 'Көп', translation: 'много', sourceLanguage: 'kk', targetLanguage: 'ru', translations: [
    { id: 'en', languageCode: 'en-US', value: '**a lot** / much', displayOrder: 2 },
    { id: 'kk', languageCode: 'kk', value: 'Көп', displayOrder: 0 },
    { id: 'tr', languageCode: 'tr', value: 'çok', displayOrder: 3 },
    { id: 'ru', languageCode: 'ru', value: 'много', displayOrder: 1 },
  ] };
  const { request, utterances } = makePlayback();
  const owner = {};
  const lines = vocabularyLines(word);
  assert.deepEqual(lines.map((line) => line.key), ['kk', 'ru', 'en', 'tr']);
  assert.deepEqual(flashcardFaces(word).back, lines.slice(1));
  for (const line of lines) {
    const language = speechLanguage(line.languageCode);
    if (language) await request(owner, line.key, pronunciationText(line.value), language);
  }
  assert.deepEqual(utterances.map(({ text, options }) => [text, options.voice]), [['много', 'ru-local'], ['a lot, much', 'us-local']]);
  assert.equal(flashcardFaces({ ...word, translations: word.translations.filter((line) => line.id !== 'kk') }).front.key, 'ru');
  assert.match(file('app/(tabs)/vocabulary.tsx'), /others\.map[\s\S]*?<PronounceButton[^>]+line=\{item\}/u);
});

test('review speakers live outside the flip press target and within the existing swipe surface', () => {
  const review = ts.createSourceFile('VocabularyReview.tsx', file('src/components/VocabularyReview.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const speakers: ts.JsxSelfClosingElement[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(review) === 'PronounceButton') speakers.push(node);
    ts.forEachChild(node, visit);
  };
  visit(review);
  assert.equal(speakers.length, 2);
  for (const speaker of speakers) {
    const ancestors: string[] = [];
    for (let node: ts.Node | undefined = speaker.parent; node; node = node.parent) {
      if (ts.isJsxElement(node)) ancestors.push(node.openingElement.tagName.getText(review));
    }
    assert.ok(ancestors.includes('GestureDetector'));
    assert.ok(!ancestors.includes('Pressable') && !ancestors.includes('TouchableOpacity'));
  }
  assert.match(review.text, /<Pressable onPress=\{flipCard\} style=\{StyleSheet\.absoluteFill\}/u);
  assert.match(review.text, /Gesture\.Pan\(\)\.activeOffsetX/u);
});

test('notebook speech uses persisted heading, list and inline text once and preserves order', () => {
  const blocks: EntryBlock[] = [
    { id: 'h1', type: 'heading', level: 1, text: 'Introduction' },
    { id: 'h2', type: 'heading', level: 2, text: 'Notes' },
    { id: 'h3', type: 'heading', level: 3, text: 'Details' },
    { id: 'p', type: 'paragraph', text: '**Strong** and _soft_ with <u>underlining</u>.' },
    { id: 'list', type: 'list', text: 'A bullet' },
    { id: 'number', type: 'list', ordered: true, text: 'Another item' },
    { id: 'check', type: 'checklist', checked: true, text: 'Finish notes' },
    { id: 'quote', type: 'quote', text: 'In her own words' },
    { id: 'legacy', type: 'paragraph', text: 'Read the [guide](https://example.org/docs(v2)) or <a href="https://example.org">the handbook</a>. https://example.org/id_x' },
  ];
  const page = { title: 'Page title', blocks, content: blocks.map((block) => block.text).join('\n\n') };
  const before = structuredClone(page);
  assert.deepEqual(extractPageSpeech(page, 'en').split('\n\n'), [
    'Page title', 'Introduction', 'Notes', 'Details', 'Strong and soft with underlining.', 'A bullet', 'Another item', 'Finish notes', 'In her own words', 'Read the guide or the handbook.',
  ]);
  assert.deepEqual(page, before);
});

test('legacy plain text works and empty, images, code, JSON and bare URLs are silent', async () => {
  const { request, utterances, issues } = makePlayback();
  for (const page of [
    { blocks: [], content: '\t\n' },
    { blocks: [], content: '{"children":[{"text":"raw JSON"}]}' },
    { blocks: [], content: 'https://example.org/raw www.example.com /' },
    { blocks: [], content: '```js\nconst answer = 42;\n```\n' },
    { blocks: [], content: '<pre>console.log(x);</pre><img src="file:///cache/secret.png">' },
    { blocks: [{ id: 'x', type: 'image', uri: 'media/private.jpeg', text: 'metadata' }, { id: 'c', type: 'code', text: 'let a = []' }], content: 'metadata\nlet a = []' } satisfies { blocks: EntryBlock[]; content: string },
  ]) {
    assert.equal(extractPageSpeech(page, 'en'), '');
    await request({}, 'empty', extractPageSpeech(page, 'en'));
  }
  assert.equal(utterances.length, 0);
  assert.deepEqual(issues, Array(6).fill('empty'));
  assert.equal(extractPageSpeech({ blocks: [], content: '<h2>Title</h2>\n1. First item\n- [x] Second item\n\n```js\nconst a = 1;\n```\nRead again.' }, 'en'), 'Title\nFirst item\nSecond item\nRead again.');
});

test('notebook honors explicit block and vocabulary column languages and skips recognizably Kazakh sentences', () => {
  const blocks: EntryBlock[] = [
    { id: 'kk', type: 'paragraph', languageCode: 'kk', text: 'Алма' },
    { id: 'en', type: 'paragraph', languageCode: 'en-GB', text: 'A note' },
    { id: 'ru', type: 'paragraph', languageCode: 'ru-RU', text: 'Заметка' },
    { id: 'mixed', type: 'paragraph', text: 'Это предложение. Бұл сөйлем. Ещё одно.' },
    { id: 'columns', type: 'vocabulary_columns', columns: [
      { languageCode: 'kk', title: 'Қазақша', cells: ['Көп'] },
      { languageCode: 'ru', title: 'Русский', cells: ['много', 'мало'] },
      { languageCode: 'en-US', title: 'English', cells: ['much'] },
    ] },
  ];
  assert.deepEqual(extractPageSpeech({ blocks }, 'ru').split('\n\n'), ['Заметка', 'Это предложение. Ещё одно.', 'много', 'мало']);
});

test('long speech chunks follow paragraphs and sentences, with bounded UTF-16 length', () => {
  const text = 'One sentence first. Another sentence second.\n\nA third sentence here.';
  assert.deepEqual(chunkSpeech(text, 45), ['One sentence first. Another sentence second.', 'A third sentence here.']);
  const long = 'Those are readable words. '.repeat(300);
  const chunks = chunkSpeech(long, 128);
  assert.ok(chunks.length > 1 && chunks.every((chunk) => chunk.length <= 128 && chunk.endsWith('.')));
  assert.equal(chunks.join(' '), long.trim());
  const emoji = '👩🏽‍💻'.repeat(60);
  const emojiChunks = chunkSpeech(emoji, 52);
  assert.equal(emojiChunks.join(''), emoji);
  assert.ok(emojiChunks.every((chunk) => chunk.length <= 52 && chunk.length % '👩🏽‍💻'.length === 0));
});

test('starting another word or page waits for native stop and stale callbacks cannot affect the new session', async () => {
  const { request, utterances, playback, events, issues } = makePlayback();
  const word = {}, reader = {};
  await request(word, 'word', 'apple');
  await request(reader, 'page-1', 'Opening the first page. '.repeat(5));
  const first = utterances[1]!;
  await request(reader, 'page-2', 'Only the second page');
  assert.deepEqual(events, ['apple', 'stop', 'Opening the first page.', 'stop', 'Only the second page']);
  first.options.onDone();
  first.options.onStopped();
  first.options.onError();
  assert.equal(utterances.length, 3);
  assert.equal(playback.buttonState(reader, 'page-2', 'en'), 'active');
  assert.deepEqual(issues, []);
});

test('a long page reads sequentially and stops cleanly between chunks and on page navigation', async () => {
  const { request, utterances, playback, issues } = makePlayback();
  const owner = {};
  const text = 'A sentence. Another sentence. '.repeat(8);
  await request(owner, 'page-1', text);
  const initial = utterances[0]!;
  initial.options.onDone();
  initial.options.onDone();
  assert.equal(utterances.length, 2);
  playback.stop(owner);
  utterances[1]!.options.onDone();
  await request(owner, 'page-2', 'The new page');
  assert.equal(utterances.length, 3);
  utterances[2]!.options.onDone();
  assert.equal(playback.buttonState(owner, 'page-2', 'en'), 'idle');
  assert.deepEqual(issues, []);
  const notebook = file('app/notebook/[id].tsx');
  assert.match(notebook, /selectJournalPage[\s\S]*?speech\.stop\(speechOwner\);[\s\S]*?setPageIndex\(target\)/u);
  assert.match(notebook, /setIndex = useCallback[\s\S]*?speech\.stop\(speechOwner\);[\s\S]*?setBookmark\(location\)/u);
});

test('rapid repeated taps during voice lookup and native stop use only the latest request', async () => {
  const voiceQuery = Promise.withResolvers<typeof voiceEn[]>();
  const stop = Promise.withResolvers<void>();
  const { request, playback, utterances } = makePlayback({ getAvailableVoicesAsync: () => voiceQuery.promise, stop: () => stop.promise });
  const owner = {};
  const first = request(owner, 'word', 'first');
  const cancelFirst = request(owner, 'word', 'first');
  const initial = request(owner, 'word', 'initial');
  voiceQuery.resolve([voiceEn]);
  await Promise.all([first, cancelFirst, initial]);
  const cancelInitial = request(owner, 'word', 'initial');
  const restart = request(owner, 'word', 'restart');
  const cancelRestart = request(owner, 'word', 'restart');
  const final = request(owner, 'word', 'final');
  assert.equal(utterances.length, 1);
  stop.resolve();
  await Promise.all([cancelInitial, restart, cancelRestart, final]);
  utterances[0]!.options.onDone();
  assert.deepEqual(utterances.map((utterance) => utterance.text), ['initial', 'final']);
  assert.equal(playback.buttonState(owner, 'word', 'en'), 'active');
});

test('scope cleanup cancels pending work and an old unmount cannot stop the current screen', async () => {
  const voiceQuery = Promise.withResolvers<typeof voiceEn[]>();
  const { request, playback, utterances, issues } = makePlayback({ getAvailableVoicesAsync: () => voiceQuery.promise });
  const leaving = {}, entering = {};
  const pending = request(leaving, 'page', 'Private note');
  playback.stop(leaving);
  voiceQuery.resolve([voiceEn]);
  await pending;
  assert.equal(utterances.length, 0);
  await request(entering, 'word', 'hello');
  playback.stop(leaving);
  assert.equal(playback.buttonState(entering, 'word', 'en'), 'active');
  playback.stop(entering);
  utterances[0]!.options.onError();
  assert.equal(playback.buttonState(entering, 'word', 'en'), 'idle');
  assert.deepEqual(issues, []);
  const scope = file('src/services/speech.ts');
  assert.match(scope, /useLayoutEffect\(\(\) => \(\) => speech\.stop\(owner\)/u);
  assert.match(scope, /return \(\) => \{ state\.remove\(\); speech\.stop\(owner\); \}/u);
  assert.match(scope, /AppState\.addEventListener\('change'[\s\S]*?else speech\.stop\(owner\)/u);
});
