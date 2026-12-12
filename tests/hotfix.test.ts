import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SaveQueue } from '../src/services/autosave.ts';
import { isExternalActivityActive, withExternalActivity } from '../src/services/externalActivity.ts';
import { DEFAULT_AUTO_LOCK_MINUTES, shouldAutoLockAfterBackground } from '../src/services/lockPolicy.ts';
import { normalizeVocabularyTranslations } from '../src/utils/vocabulary.ts';
import { useLanguage } from '../src/localization/useLanguage.ts';
import { contrastRatio, paletteFor, resolveAppearance } from '../src/services/appearance.ts';
import { PageTurnGate, clampPageIndex, effectivePageAnimation, nextPageIndex, resolveNotebookPageIndex, resolvePageIndex, shouldCommitPageTurn, swipeDirection } from '../src/utils/pageTurn.ts';
import { monthGrid, moveCalendarSelection, shiftMonth, visibleCalendarDates, weekStart } from '../src/utils/calendar.ts';

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('global appearance resolves Light, Dark and System palettes without touching notebook themes', () => {
  assert.equal(resolveAppearance('light', true), 'light');
  assert.equal(resolveAppearance('dark', false), 'dark');
  assert.equal(resolveAppearance('system', true), 'dark');
  assert.equal(resolveAppearance('system', false), 'light');
  assert.notEqual(paletteFor('dark', false).background, paletteFor('light', false).background);
  assert.equal(paletteFor('system', true).ink, paletteFor('dark', false).ink);
  for (const palette of [paletteFor('light', false), paletteFor('dark', false)]) {
    assert.ok(contrastRatio(palette.primaryText, palette.appBackground) >= 4.5);
    assert.ok(contrastRatio(palette.cardText, palette.cardBackground) >= 4.5);
    assert.ok(contrastRatio(palette.selectedText, palette.selectedBackground) >= 4.5);
    assert.ok(contrastRatio(palette.accentForeground, palette.accentSurface) >= 4.5);
    assert.ok(contrastRatio(palette.icon, palette.iconContainer) >= 3);
  }
});

test('calendar date helpers cover week starts, leap months, month boundaries and navigation', () => {
  assert.equal(weekStart('2024-02-29'), '2024-02-26');
  assert.equal(monthGrid('2024-02').filter(Boolean).length, 29);
  assert.equal(monthGrid('2025-02').filter(Boolean).length, 28);
  assert.equal(shiftMonth('2024-12', 1), '2025-01');
  assert.equal(shiftMonth('2025-01', -1), '2024-12');
  assert.deepEqual(visibleCalendarDates('week', '2024-02-29', '2024-02'), ['2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02', '2024-03-03']);
  assert.equal(moveCalendarSelection('2024-02-29', 'week', 1), '2024-03-07');
  assert.equal(moveCalendarSelection('2024-02-29', 'month', 1), '2024-03-29');
});

test('page gestures commit at progress or velocity thresholds and clamp the page index', () => {
  assert.equal(shouldCommitPageTurn(50, 100, 400), false);
  assert.equal(shouldCommitPageTurn(80, 0, 400), true);
  assert.equal(shouldCommitPageTurn(10, -900, 400), true);
  assert.equal(nextPageIndex(0, -1, 4), 0);
  assert.equal(nextPageIndex(3, 1, 4), 3);
  assert.equal(nextPageIndex(1, 1, 4), 2);
  for (const pageCount of [0, 1, 2, 100]) {
    for (let index = -2; index <= pageCount + 2; index += 1) {
      for (const direction of [-1, 1] as const) {
        const next = nextPageIndex(index, direction, pageCount);
        assert.ok(next >= 0);
        assert.ok(next <= Math.max(0, pageCount - 1));
      }
    }
  }
  let rapidIndex = 0;
  for (let swipe = 0; swipe < 250; swipe += 1) rapidIndex = nextPageIndex(rapidIndex, swipe % 2 ? -1 : 1, 100);
  assert.equal(rapidIndex, 0);
  assert.equal(nextPageIndex(0, -1, 0), 0);
  assert.equal(nextPageIndex(0, 1, 1), 0);
  assert.equal(nextPageIndex(99, 1, 100), 99);
  assert.equal(nextPageIndex(1, -1, 2), 0);
  assert.equal(clampPageIndex(Number.NaN, 100), 0);
  assert.equal(clampPageIndex(Number.POSITIVE_INFINITY, 100), 0);
  assert.equal(clampPageIndex(999, 2), 1);
  const pages = [{ entryId: 'entry-a', segment: 0, date: '2025-04-01' }, { entryId: 'entry-b', segment: 1, date: '2025-04-02' }];
  assert.equal(resolvePageIndex('{"entryId":"deleted-entry","segment":5}', pages), 0);
  assert.equal(resolvePageIndex('{"entryId":"entry-b","segment":1}', pages), 1);
  assert.equal(resolvePageIndex('99', pages), 1);
  assert.equal(resolvePageIndex('not-json', pages), 0);
  assert.equal(resolvePageIndex('{"entryId":"entry-b","segment":1}', pages, '2025-04-01'), 0);
  assert.equal(resolvePageIndex('1', []), 0);
  assert.equal(swipeDirection(-90, 8, -900, 400), 1);
  assert.equal(swipeDirection(90, 8, 900, 400), -1);
  assert.equal(swipeDirection(90, 100, 900, 400), null);
  assert.equal(effectivePageAnimation('realistic', false), 'realistic');
  assert.equal(effectivePageAnimation('realistic', true), 'none');
  const gate = new PageTurnGate();
  const first = gate.begin(0, 1, 3);
  assert.deepEqual(first, { ticket: 1, target: 1 });
  assert.equal(gate.begin(1, 1, 3), null);
  assert.equal(gate.owns(first?.ticket ?? 0), true);
  gate.cancel();
  assert.equal(gate.owns(first?.ticket ?? 0), false);
});

test('general bookmarks follow the same page across reorder, deletion, and old numeric settings', () => {
  const pages = [{ id: 'c' }, { id: 'a' }, { id: 'b' }];
  const saved = JSON.stringify({ pageId: 'b', index: 0 });
  assert.equal(resolveNotebookPageIndex(saved, pages), 2);
  assert.equal(resolveNotebookPageIndex(saved, pages, 'a'), 1);
  assert.equal(resolveNotebookPageIndex(saved, pages.slice(0, 2)), 0);
  assert.equal(resolveNotebookPageIndex('8', pages), 2);
  assert.equal(resolveNotebookPageIndex(saved, []), 0);
});

test('reconfiguring a reader invalidates an in-flight completion and restores the remaining page', () => {
  const gate = new PageTurnGate();
  const before = gate.begin(1, 1, 3)!;
  gate.cancel();
  const pages = [{ id: 'first' }, { id: 'selected' }];
  const index = resolveNotebookPageIndex('{"pageId":"selected","index":1}', pages);
  assert.equal(index, 1);
  assert.equal(gate.begin(index, 1, pages.length), null);
  const after = gate.begin(index, -1, pages.length)!;
  assert.equal(gate.owns(before.ticket), false);
  assert.equal(gate.owns(after.ticket), true);
  assert.equal(after.target, 0);
});

test('shared pager is the active reader path and owns cancellation, mode changes and arrows', () => {
  const reader = file('app/notebook/[id].tsx');
  const pager = file('src/components/book/BookPager.tsx');
  assert.match(reader, /<BookPager index=\{safePageIndex\}/u);
  assert.match(reader, /<BookPager index=\{index\}/u);
  assert.match(pager, /gate\.cancel\(\)/u);
  assert.match(pager, /cancelAnimation\(progress\)/u);
  assert.match(pager, /accessibilityLabel=\{step < 0 \? msg\('uiPreviousPage'\) : msg\('uiNextPage'\)\}/u);
  assert.match(pager, /activeOffsetX\(\[-22, 22\]\)\.failOffsetY\(\[-13, 13\]\)/u);
  assert.match(pager, /if \(resolved \|\| !gate\.owns\(next\.ticket\)\) \{ image\?\.dispose\(\)/u);
  assert.match(reader, /resolvePageIndex\(current\?\.location \?\? rememberedPage/u);
});

test('pager keeps JavaScript navigation off the UI runtime and schedules only completion on RN', () => {
  const pager = file('src/components/book/BookPager.tsx');
  assert.match(pager, /Gesture\.Pan\(\)\.runOnJS\(true\)/u);
  assert.match(pager, /scheduleOnRN\(commit, ticket, target\)/u);
  assert.doesNotMatch(pager, /runOnJS\(commit/u);
});

test('calendar route links retain the requested date and open actual planner and journal destinations', () => {
  const calendar = file('app/calendar.tsx');
  const journal = file('app/(tabs)/journal.tsx');
  const planner = file('app/(tabs)/planner.tsx');
  const activity = file('src/database/calendarActivity.ts');
  assert.match(calendar, /pathname: '\/planner-day', params: \{ date: selected/u);
  assert.match(calendar, /pathname: '\/journal-day', params: \{ date: selected/u);
  assert.match(activity, /SELECT id,entry_date,title,notebook_id FROM entries/u);
  assert.match(activity, /task_date BETWEEN \? AND \?/u);
  assert.match(journal, /pathname: '\/calendar', params: \{ date \}/u);
  assert.match(planner, /pathname: '\/calendar'/u);
  assert.match(planner, /openAddOnMount/);
});

test('lock policy defaults to one minute and only locks after an eligible background interval', () => {
  assert.equal(DEFAULT_AUTO_LOCK_MINUTES, 1);
  const base = { pinConfigured: true, backgroundedAt: 10_000, now: 69_999, delayMinutes: 1 };
  assert.equal(shouldAutoLockAfterBackground(base), false);
  assert.equal(shouldAutoLockAfterBackground({ ...base, now: 70_000 }), true);
  assert.equal(shouldAutoLockAfterBackground({ ...base, delayMinutes: 0 }), true);
  assert.equal(shouldAutoLockAfterBackground({ ...base, pinConfigured: false, now: 70_000 }), false);
  assert.equal(shouldAutoLockAfterBackground({ ...base, externalActivity: true, now: 70_000 }), false);
  assert.equal(shouldAutoLockAfterBackground({ ...base, backgroundedAt: null, now: 70_000 }), false);
});

test('external activity suppression is scoped and always released after success or failure', async () => {
  let finish!: () => void;
  const pending = withExternalActivity(() => new Promise<void>((resolve) => { finish = resolve; }));
  assert.equal(isExternalActivityActive(), true);
  finish();
  await pending;
  assert.equal(isExternalActivityActive(Date.now() + 2_100), false);
  await assert.rejects(withExternalActivity(async () => { throw new Error('picker failed'); }), /picker failed/u);
  assert.equal(isExternalActivityActive(Date.now() + 2_100), false);
});

test('large Cyrillic drafts keep only the newest queued editor value', async () => {
  const persisted: string[] = [];
  const queue = new SaveQueue<string>(async (value) => {
    await new Promise((resolve) => setTimeout(resolve, 2));
    persisted.push(value);
  });
  const draft = 'Қазақша күнделік · кітапхана · ';
  const older = draft.repeat(20) + 'алдыңғы';
  const latest = draft.repeat(25) + 'соңғы';
  assert.ok(Array.from(latest).length >= 500);
  void queue.enqueue(older);
  void queue.enqueue(latest);
  await queue.flush();
  assert.equal(persisted.at(-1), latest);

  const editor = file('app/notebook/[id]/edit.tsx');
  const journal = file('app/(tabs)/journal.tsx');
  assert.match(editor, /useState\(\(\) => pageId \?\? randomUUID\(\)\)/u);
  assert.doesNotMatch(editor, /setDocumentId/u);
  assert.match(editor, /key=\{block\.id\}/u);
  assert.match(editor, /value=\{block\.text \?\? ''\}/u);
  assert.match(journal, /key=\{block\.id\}/u);
  assert.match(journal, /onChangeText=\{\(text\) => updateBlock\(block\.id, text\)\}/u);
  assert.match(journal, /loadSequence\.current/u);
});

test('system image-picker flows use a finally-scoped external activity guard', () => {
  const guard = file('src/services/externalActivity.ts');
  const notebookEditor = file('app/notebook/[id]/edit.tsx');
  const journalEditor = file('app/(tabs)/journal.tsx');
  const transfer = file('src/services/vocabularyTransfer.ts');
  assert.match(guard, /finally\s*\{/u);
  assert.match(notebookEditor, /withExternalActivity\(\(\) => ImagePicker\.launchImageLibraryAsync/u);
  assert.match(journalEditor, /withExternalActivity\(\(\) => ImagePicker\.launchImageLibraryAsync/u);
  assert.match(notebookEditor, /result\.canceled/u);
  assert.match(journalEditor, /picked\.canceled/u);
  assert.match(transfer, /withExternalActivity\(\(\) => DocumentPicker\.getDocumentAsync/u);
  assert.match(transfer, /withExternalActivity\(\(\) => Sharing\.shareAsync/u);
});

test('screenshot prevention is absent while PIN unlock keeps the navigation stack mounted', () => {
  const layout = file('app/_layout.tsx');
  assert.doesNotMatch(layout, /usePreventScreenCapture|preventScreenCaptureAsync|FLAG_SECURE/u);
  assert.ok(layout.indexOf('<Stack') >= 0);
  assert.ok(layout.indexOf('{locked ? <Modal') > layout.indexOf('<Stack'));
  assert.match(layout, /verifyPin\(pin\)/u);
  assert.match(layout, /authenticateBiometric\(\)/u);
});

test('Android startup uses the branded native splash until the app or lock screen is ready', () => {
  const layout = file('app/_layout.tsx');
  const { expo } = JSON.parse(file('app.json'));
  const splash = expo.plugins.find((entry: unknown) => Array.isArray(entry) && entry[0] === 'expo-splash-screen')[1].android;
  assert.equal(expo.android.icon, './assets/images/lumi-icon.png');
  assert.equal(splash.image, './assets/images/lumi-splash-emblem.png');
  assert.equal(splash.resizeMode, 'contain');
  assert.equal(splash.backgroundColor, expo.android.adaptiveIcon.backgroundColor);
  assert.match(layout, /SplashScreen\.preventAutoHideAsync\(\)/u);
  assert.match(layout, /if \(!initialized\) return null/u);
  assert.match(layout, /onShow=\{\(\) => \{[^\n]+setLockVisible\(true\); hideSplash\(\); clearResumeShield\(\); \}\}/u);
  assert.match(layout, /if \(splashHidden\.current\) return/u);
  assert.doesNotMatch(layout, /splashOpacity|splashScale/u);
});

test('editor tab routes each notebook kind explicitly and missing notebooks show a readable error', () => {
  const editorTab = file('app/(tabs)/editor.tsx');
  const reader = file('app/notebook/[id].tsx');
  const editor = file('app/notebook/[id]/edit.tsx');
  for (const route of ['/notebook/[id]/edit', '/(tabs)/journal', '/(tabs)/vocabulary', '/(tabs)/planner']) assert.ok(editorTab.includes(route), `missing route ${route}`);
  assert.match(editor, /msg\('uiNotebookNotFound'\)/u);
  assert.match(editor, /router\.canGoBack\(\) \? router\.back\(\)/u);
  assert.match(reader, /requestedPageId && generalPages\.some/u);
});

test('vocabulary translation drafts accept three and four languages, reject duplicates, and retain existing IDs', () => {
  useLanguage.getState().select('kk'); // UI language now follows the device; these messages are asserted in Kazakh.
  const three = normalizeVocabularyTranslations([
    { id: 'kk-id', languageCode: 'KK', value: 'алма' },
    { id: 'ru-id', languageCode: 'ru', value: 'яблоко' },
    { id: 'en-id', languageCode: 'en', value: 'apple' }
  ]);
  const four = normalizeVocabularyTranslations([...three, { id: 'tr-id', languageCode: 'tr', value: 'elma' }]);
  assert.equal(three.length, 3);
  assert.equal(four.length, 4);
  assert.equal(four[0]?.id, 'kk-id');
  assert.throws(() => normalizeVocabularyTranslations([{ languageCode: 'en', value: 'apple' }, { languageCode: 'EN', value: 'fruit' }]), /Әр тіл/u);

  const vocabulary = file('app/(tabs)/vocabulary.tsx');
  const repository = file('src/database/repository.ts');
  const transfer = file('src/services/vocabularyTransfer.ts');
  assert.match(vocabulary, /editTranslations\.map/u);
  assert.match(vocabulary, /moveTranslation\(index/u);
  assert.match(vocabulary, /saveMultilingualWord\(db, \{[^\n]*id: editing\.id/u);
  assert.match(repository, /SELECT id,language_code FROM vocabulary_translations WHERE entry_id=\?/u);
  assert.match(repository, /ON CONFLICT\(entry_id,language_code\) DO UPDATE/u);
  assert.match(repository, /existingByLanguage\.get\(item\.languageCode\)/u);
  assert.match(transfer, /FROM vocabulary_translations WHERE entry_id IN/u);
  assert.match(transfer, /saveMultilingualWord\(db/u);
});

test('vocabulary notebook pages open the complete scrollable reader separately from word collection', () => {
  const reader = file('app/notebook/[id].tsx');
  assert.match(reader, /msg\('uiWordCollection'\)[^\n]{0,15}\{total\}/u);
  assert.match(reader, /<FlatList data=\{rows \?\? \[\]\}/u);
  assert.match(reader, /msg\('uiNotebookPages'\)[^\n]{0,15}\{pages\.length\}/u);
  assert.match(reader, /pageId: page\.id/u);
  assert.match(reader, /numberOfLines=\{3\}/u);
  assert.match(reader, /<ScrollView style=\{readerStyles\.generalPageScroll\}/u);
  assert.match(reader, /page\.blocks\.map/u);
  assert.match(reader, /msg\('uiDeletePage'\)/u);
});

test('global search debounces requests, ignores stale responses, and routes pages to read mode', () => {
  const search = file('app/search.tsx');
  assert.match(search, /setTimeout\(\(\) => \{/u);
  assert.match(search, /180/u);
  assert.match(search, /requestSequence\.current === requestId/u);
  assert.match(search, /pageId: item\.id/u);
  assert.match(search, /pathname: '\/notebook\/\[id\]'/u);
});
