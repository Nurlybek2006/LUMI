import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { findUrls, parseRichText, safeWebUrl } from '../src/utils/links.ts';
import { initialLanguage, languageFromLocale, resolveDeviceLanguage } from '../src/localization/systemLanguage.ts';
import { CHECKPOINT_MS, MAX_SEGMENT_MS, UsageTracker, localDateKey, splitByLocalDay, type UsageSlice } from '../src/services/usageTracker.ts';
import { addUsage, ensureUsageStartDate, readUsage, readUsageStartDate, USAGE_STARTED_KEY } from '../src/database/appUsage.ts';
import { migrations } from '../src/database/migrations.ts';
import { daysInMonth, formatDuration, monthHeatmap, summarizeMonth, usageLevel } from '../src/utils/usageCalendar.ts';
import { keyboardOverlap, sheetHeight } from '../src/utils/keyboardInset.ts';

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const MIN = 60_000;

// ---------- Task 1: links ----------

test('links: detects http, https and www URLs with paths, queries, fragments and Unicode', () => {
  assert.deepEqual(findUrls('https://pubmed.ncbi.nlm.nih.gov/37772882/').map(m => m.url), ['https://pubmed.ncbi.nlm.nih.gov/37772882/']);
  assert.deepEqual(findUrls('see http://example.com now').map(m => m.text), ['http://example.com']);
  assert.deepEqual(findUrls('www.example.com').map(m => m.url), ['https://www.example.com']);
  assert.equal(findUrls('https://a.org/p/q?x=1&y=two#part')[0]?.url, 'https://a.org/p/q?x=1&y=two#part');
  assert.equal(findUrls('https://kk.wikipedia.org/wiki/Абай_Құнанбайұлы')[0]?.url, 'https://kk.wikipedia.org/wiki/Абай_Құнанбайұлы');
  assert.equal(findUrls('Сілтеме:https://example.kz/жол')[0]?.url, 'https://example.kz/жол');
});

test('links: multiple links in one paragraph keep the text between them', () => {
  const text = 'A https://one.com, then www.two.org/x and http://three.net.';
  assert.deepEqual(findUrls(text).map(m => m.text), ['https://one.com', 'www.two.org/x', 'http://three.net']);
  const segments = parseRichText(text);
  assert.equal(segments.map(s => s.text).join(''), text);
  assert.equal(segments.filter(s => s.url).length, 3);
});

test('links: trailing punctuation is excluded, balanced parentheses are kept', () => {
  assert.equal(findUrls('Read https://example.com/page.')[0]?.text, 'https://example.com/page');
  assert.equal(findUrls('Read https://example.com/page, please')[0]?.text, 'https://example.com/page');
  assert.equal(findUrls('Done? https://example.com/a!')[0]?.text, 'https://example.com/a');
  assert.equal(findUrls('(see https://example.com/x)')[0]?.text, 'https://example.com/x');
  assert.equal(findUrls('https://en.wikipedia.org/wiki/Mercury_(planet)')[0]?.text, 'https://en.wikipedia.org/wiki/Mercury_(planet)');
  assert.equal(findUrls('(https://en.wikipedia.org/wiki/Mercury_(planet)).')[0]?.text, 'https://en.wikipedia.org/wiki/Mercury_(planet)');
  assert.equal(findUrls('«https://example.com»')[0]?.text, 'https://example.com');
});

test('links: emails, numbers, words and other schemes are not linkified', () => {
  assert.deepEqual(findUrls('mail me: user@www.example.com'), []);
  assert.deepEqual(findUrls('3.14 and 37772882 and example.com'), []);
  assert.deepEqual(findUrls('javascript:alert(1) data:text/html,x file:///etc/passwd'), []);
  assert.deepEqual(findUrls('xhttps://example.com abcwww.example.com'), []);
  assert.deepEqual(findUrls('www.com'), []);
  assert.deepEqual(findUrls('https://'), []);
});

test('links: URL validation only allows web schemes and rejects unsafe forms', () => {
  assert.equal(safeWebUrl('javascript:alert(1)'), null);
  assert.equal(safeWebUrl('JAVASCRIPT://example.com'), null);
  assert.equal(safeWebUrl('intent://scan/#Intent;scheme=zxing;end'), null);
  assert.equal(safeWebUrl('https://user:pass@evil.com'), null);
  assert.equal(safeWebUrl('https://exa mple.com'), null);
  assert.equal(safeWebUrl('HTTPS://Example.com/A'), 'https://Example.com/A');
  assert.equal(safeWebUrl('http://localhost:8081/x'), 'http://localhost:8081/x');
  assert.equal(safeWebUrl('https://' + 'a'.repeat(3000) + '.com'), null);
});

test('links: bold and italic markers are preserved and never split a URL', () => {
  const underscored = parseRichText('Open https://site.com/a_b_c now');
  assert.deepEqual(underscored.find(s => s.url)?.url, 'https://site.com/a_b_c');
  assert.equal(underscored.some(s => s.italic), false);
  const bold = parseRichText('**Read https://x.com/p** and _note_');
  assert.deepEqual(bold.find(s => s.url), { text: 'https://x.com/p', url: 'https://x.com/p', bold: true });
  assert.deepEqual(bold.find(s => s.italic), { text: 'note', italic: true });
  assert.deepEqual(parseRichText('**bold** plain'), [{ text: 'bold', bold: true }, { text: ' plain' }]);
  assert.deepEqual(parseRichText(''), []);
});

test('links: readers use the shared link-aware renderer and editors keep plain TextInput', () => {
  assert.match(file('src/components/book/PageSurface.tsx'), /from '@\/components\/RichText'/u);
  assert.match(file('app/notebook/[id].tsx'), /from '@\/components\/RichText'/u);
  assert.doesNotMatch(file('app/notebook/[id].tsx'), /function FormattedText/u);
  const rich = file('src/components/RichText.tsx');
  assert.match(rich, /safeWebUrl\(url\)/u);
  assert.match(rich, /accessibilityRole="link"/u);
  assert.doesNotMatch(file('app/notebook/[id]/edit.tsx'), /RichText/u);
});

// ---------- Task 3: language ----------

test('language: device locales map to supported translations with regional variants', () => {
  assert.equal(languageFromLocale('kk-KZ'), 'kk');
  assert.equal(languageFromLocale('kk_KZ'), 'kk');
  assert.equal(languageFromLocale('ru-RU'), 'ru');
  assert.equal(languageFromLocale('en-US'), 'en');
  assert.equal(languageFromLocale('fr_FR'), 'fr');
  assert.equal(languageFromLocale('uz-Latn-UZ'), 'uz');
  assert.equal(languageFromLocale('pt-BR'), 'pt');
  assert.equal(languageFromLocale('zh-Hans-CN'), 'zh-Hans');
  assert.equal(languageFromLocale('zh-CN'), 'zh-Hans');
  assert.equal(languageFromLocale('zh-TW'), null);
  assert.equal(languageFromLocale('ja-JP'), null);
  assert.equal(languageFromLocale(''), null);
  assert.equal(languageFromLocale(undefined), null);
});

test('language: first launch uses the device language, unsupported or failed detection falls back to English', () => {
  assert.equal(resolveDeviceLanguage(['kk-KZ']), 'kk');
  assert.equal(resolveDeviceLanguage(['ru-RU']), 'ru');
  assert.equal(resolveDeviceLanguage(['de-DE']), 'de');
  assert.equal(resolveDeviceLanguage(['ja-JP']), 'en');
  assert.equal(resolveDeviceLanguage(['ja-JP', 'ru-RU']), 'ru');
  assert.equal(resolveDeviceLanguage([]), 'en');
  assert.equal(resolveDeviceLanguage([null, undefined, '']), 'en');
});

test('language: a saved manual choice is never overwritten by detection', () => {
  assert.equal(initialLanguage('kk', ['en-US']), 'kk');
  assert.equal(initialLanguage('en', ['kk-KZ']), 'en');
  assert.equal(initialLanguage(null, ['ru-RU']), 'ru');
  assert.equal(initialLanguage('xx', ['ja-JP']), 'en');
  const layout = file('app/_layout.tsx');
  assert.match(layout, /initialLanguage\(saved, deviceLocales\(\)\)/u);
  assert.doesNotMatch(layout, /writeSetting\(db, ?LANGUAGE_SETTING_KEY/u); // detection is not persisted as a choice
  assert.match(file('app/settings.tsx'), /writeSetting\(db,'ui_language',code\)/u);
  assert.doesNotMatch(file('src/localization/useLanguage.ts'), /language:'kk'/u);
});

// ---------- Task 4: usage tracking ----------

function memoryStore() {
  const totals: Record<string, number> = {};
  let writes = 0;
  return {
    totals, get writes() { return writes; },
    add: async (slices: UsageSlice[]) => { writes += 1; for (const s of slices) totals[s.date] = (totals[s.date] ?? 0) + s.ms; }
  };
}
function clock(start: number) { const c = { now: start, advance(ms: number) { c.now += ms; } }; return c; }
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

test('usage: a session starts on active, pauses on background and resumes on foreground', async () => {
  const store = memoryStore(); const c = clock(at(2026, 12, 1, 9));
  const tracker = new UsageTracker(store, () => c.now);
  tracker.resume(); c.advance(30_000); await tracker.pause();
  c.advance(60 * MIN); // background: not counted
  tracker.resume(); c.advance(45_000); await tracker.pause();
  assert.equal(store.totals['2026-12-01'], 75_000);
  assert.equal(tracker.isActive, false);
});

test('usage: repeated and rapid AppState events never double count', async () => {
  const store = memoryStore(); const c = clock(at(2026, 12, 2, 10));
  const tracker = new UsageTracker(store, () => c.now);
  tracker.resume(); c.advance(10_000); tracker.resume(); c.advance(10_000); tracker.resume();
  await tracker.pause(); await tracker.pause(); await tracker.pause();
  for (let i = 0; i < 20; i += 1) { tracker.resume(); c.advance(500); void tracker.pause(); c.advance(2_000); }
  await tracker.settle();
  assert.equal(store.totals['2026-12-02'], 20_000 + 20 * 500);
});

test('usage: checkpoints persist periodically and a crash loses at most one interval without over-counting', async () => {
  const store = memoryStore(); const c = clock(at(2026, 12, 3, 8));
  let tracker = new UsageTracker(store, () => c.now);
  tracker.resume();
  for (let i = 0; i < 5; i += 1) { c.advance(CHECKPOINT_MS); await tracker.checkpoint(); }
  c.advance(30_000); // crash here: the open 30 s is not persisted and nothing is left "open"
  assert.equal(store.totals['2026-12-03'], 5 * CHECKPOINT_MS);
  assert.equal(store.writes, 5);
  c.advance(3 * 3_600_000); // app restarted hours later
  tracker = new UsageTracker(store, () => c.now);
  tracker.resume(); c.advance(20_000); await tracker.pause();
  assert.equal(store.totals['2026-12-03'], 5 * CHECKPOINT_MS + 20_000);
});

test('usage: frozen JS or a forward clock jump credits at most one bounded segment', async () => {
  const store = memoryStore(); const c = clock(at(2026, 12, 4, 8));
  const tracker = new UsageTracker(store, () => c.now);
  tracker.resume(); c.advance(5 * 3_600_000); await tracker.checkpoint();
  assert.equal(store.totals['2026-12-04'], MAX_SEGMENT_MS);
});

test('usage: a backwards clock change drops the interval instead of producing negative time', async () => {
  const store = memoryStore(); const c = clock(at(2026, 12, 5, 8));
  const tracker = new UsageTracker(store, () => c.now);
  tracker.resume(); c.advance(-10 * MIN); await tracker.checkpoint();
  c.advance(40_000); await tracker.pause();
  assert.equal(store.totals['2026-12-05'], 40_000);
});

test('usage: sessions crossing midnight are split across calendar dates, including leap day and year end', async () => {
  assert.deepEqual(splitByLocalDay(at(2024, 2, 28, 23, 59), at(2024, 2, 29, 0, 1)), [{ date: '2024-02-28', ms: MIN }, { date: '2024-02-29', ms: MIN }]);
  assert.deepEqual(splitByLocalDay(at(2025, 12, 31, 23, 59, ), at(2026, 1, 1, 0, 0) + 30_000), [{ date: '2025-12-31', ms: MIN }, { date: '2026-01-01', ms: 30_000 }]);
  const store = memoryStore(); const c = clock(at(2026, 12, 6, 23, 59));
  const tracker = new UsageTracker(store, () => c.now);
  tracker.resume(); c.advance(90_000); await tracker.pause();
  assert.equal(store.totals['2026-12-06'], MIN);
  assert.equal(store.totals['2026-12-07'], 30_000);
});

test('usage: dates follow the current local time zone while durations stay absolute', () => {
  const previous = process.env.TZ;
  try {
    const instant = Date.UTC(2026, 11, 7, 20, 30); // 20:30 UTC
    process.env.TZ = 'Asia/Almaty';
    const almaty = localDateKey(instant);
    process.env.TZ = 'America/New_York';
    const newYork = localDateKey(instant);
    if (almaty !== newYork) { assert.equal(almaty, '2026-12-08'); assert.equal(newYork, '2026-12-07'); }
    const total = splitByLocalDay(instant, instant + 10 * MIN).reduce((sum, s) => sum + s.ms, 0);
    assert.equal(total, 10 * MIN);
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

function usageDb() {
  const db = new DatabaseSync(':memory:');
  for (const migration of migrations) db.exec(migration.sql);
  const adapter = {
    runAsync: async (sql: string, ...params: (string | number)[]) => db.prepare(sql).run(...params),
    getAllAsync: async (sql: string, ...params: (string | number)[]) => db.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, ...params: (string | number)[]) => db.prepare(sql).get(...params) ?? null,
  };
  return { db, adapter: adapter as unknown as import('expo-sqlite').SQLiteDatabase };
}

test('usage SQLite: migration is additive, daily rows accumulate without duplicates and range queries work', async () => {
  const { db, adapter } = usageDb();
  try {
    const now = at(2026, 12, 8, 12);
    db.prepare('INSERT INTO notebooks(id,title,icon,theme_id,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('keep', 'Kept', 'book', 'warm', 0, 'x', 'x');
    await addUsage(adapter, [{ date: '2026-12-08', ms: 15 * MIN }], now);
    await addUsage(adapter, [{ date: '2026-12-08', ms: 76 * MIN }, { date: '2026-12-09', ms: 5 * MIN }], now);
    await addUsage(adapter, [{ date: '2026-12-09', ms: 0 }, { date: 'bad', ms: MIN }], now);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM app_usage_daily').get()?.c, 2);
    assert.deepEqual(await readUsage(adapter, '2026-12-01', '2026-12-31'), { '2026-12-08': 91 * MIN, '2026-12-09': 5 * MIN });
    assert.deepEqual(await readUsage(adapter, '2026-11-01', '2026-11-30'), {});
    await addUsage(adapter, [{ date: '2026-12-10', ms: 30 * 3_600_000 }], now);
    assert.equal((await readUsage(adapter, '2026-12-10', '2026-12-10'))['2026-12-10'], 86_400_000);
    assert.throws(() => db.prepare('INSERT INTO app_usage_daily(usage_date,foreground_ms,updated_at) VALUES(?,?,?)').run('2026-12-11', -1, 'x'));
    assert.equal(db.prepare('SELECT title FROM notebooks WHERE id=?').get('keep')?.title, 'Kept');
    const usageMigration = migrations.find((migration) => migration.version === 8)?.sql ?? '';
    assert.match(usageMigration, /CREATE TABLE IF NOT EXISTS app_usage_daily/u);
    assert.doesNotMatch(usageMigration, /DROP|DELETE|ALTER/u);
  } finally { db.close(); }
});

test('usage SQLite: the first tracked date is recorded once and never moved', async () => {
  const { db, adapter } = usageDb();
  try {
    assert.equal(await ensureUsageStartDate(adapter, at(2026, 12, 10)), '2026-12-10');
    assert.equal(await ensureUsageStartDate(adapter, at(2027, 1, 5)), '2026-12-10');
    assert.equal(db.prepare('SELECT value FROM app_settings WHERE key=?').get(USAGE_STARTED_KEY)?.value, '2026-12-10');
    assert.equal(await readUsageStartDate(adapter), '2026-12-10');
    db.prepare('DELETE FROM app_settings WHERE key=?').run(USAGE_STARTED_KEY); // e.g. replaced by a backup restore
    assert.equal(await readUsageStartDate(adapter), null);
    await addUsage(adapter, [{ date: '2026-12-11', ms: MIN }], at(2026, 12, 11));
    assert.equal(await readUsageStartDate(adapter), '2026-12-11');
  } finally { db.close(); }
});

test('usage tracker persists through the SQLite store across an app restart', async () => {
  const { db, adapter } = usageDb();
  try {
    const c = clock(at(2026, 12, 10, 21));
    let tracker = new UsageTracker({ add: (s, n) => addUsage(adapter, s, n) }, () => c.now);
    tracker.resume(); c.advance(CHECKPOINT_MS); await tracker.checkpoint(); c.advance(20_000); await tracker.pause();
    tracker = new UsageTracker({ add: (s, n) => addUsage(adapter, s, n) }, () => c.now);
    tracker.resume(); c.advance(40_000); await tracker.pause();
    assert.equal((await readUsage(adapter, '2026-12-10', '2026-12-10'))['2026-12-10'], 2 * MIN);
  } finally { db.close(); }
});

test('usage wiring: one global AppState listener, foreground-only timer, mounted once at the root', () => {
  const service = file('src/services/usageTracking.ts');
  assert.equal(service.match(/AppState\.addEventListener/gu)?.length, 1);
  assert.match(service, /running\?\.stop\(\)/u);
  assert.match(service, /stopTimer\(\);\s*void tracker\.pause\(\)/u);
  assert.match(file('app/_layout.tsx'), /useEffect\(\(\) => startUsageTracking\(db\), \[db\]\)/u);
  assert.equal([file('app/statistics.tsx'), file('src/components/UsageActivity.tsx')].some(s => /setInterval|AppState/u.test(s)), false);
});

// ---------- Task 4: heatmap and formatting ----------

test('duration formatting is localized and never rounds up', () => {
  assert.equal(formatDuration('kk', 91 * MIN), '1 сағ 31 мин');
  assert.equal(formatDuration('ru', 91 * MIN), '1 ч 31 мин');
  assert.equal(formatDuration('en', 91 * MIN), '1 hr 31 min');
  assert.equal(formatDuration('en', 0), '0 min');
  assert.equal(formatDuration('kk', 40_000), '<1 мин');
  assert.equal(formatDuration('en', 59 * MIN + 59_000), '59 min');
  assert.equal(formatDuration('ru', 2 * 3_600_000), '2 ч');
  assert.equal(formatDuration('en', 2 * 3_600_000 + 12 * MIN), '2 hr 12 min');
  assert.equal(formatDuration('fr', 15 * MIN), '15 min');
  assert.equal(formatDuration('en', Number.NaN), '0 min');
});

test('heatmap levels scale from none to very high', () => {
  assert.deepEqual([0, 1, 14 * MIN, 15 * MIN, 44 * MIN, 45 * MIN, 89 * MIN, 90 * MIN, 5 * 3_600_000].map(usageLevel), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
});

test('monthly heatmap aligns weekdays, has real dates only, handles leap years and future days', () => {
  // December 2026 starts on Tuesday.
  const monday = monthHeatmap('2026-12', { '2026-12-01': 15 * MIN, '2026-12-02': 91 * MIN, '2026-12-20': 5 * MIN }, '2026-12-10', 1);
  assert.equal(monday[0]?.[0], null);
  assert.equal(monday[0]?.[1]?.date, '2026-12-01');
  assert.equal(monday.every(column => column.length === 7), true);
  const cells = monday.flat().filter(Boolean);
  assert.equal(cells.length, 31);
  assert.equal(cells.find(c => c?.date === '2026-12-02')?.level, 4);
  const future = cells.find(c => c?.date === '2026-12-20');
  assert.equal(future?.future, true); assert.equal(future?.ms, 0); assert.equal(future?.level, 0);
  const sunday = monthHeatmap('2026-12', {}, '2026-12-10', 0);
  assert.equal(sunday[0]?.[2]?.date, '2026-12-01');
  assert.equal(monthHeatmap('2024-02', {}, '2024-03-01', 1).flat().filter(Boolean).length, 29);
  assert.equal(monthHeatmap('2025-02', {}, '2025-03-01', 1).flat().filter(Boolean).length, 28);
  assert.equal(monthHeatmap('2021-02', {}, '2021-03-01', 1).length, 4); // Feb 2021 starts on Monday: exactly 4 weeks
  assert.equal(daysInMonth('2100-02'), 28);
  assert.equal(daysInMonth('2000-02'), 29);
});

test('monthly summary covers zero activity, tracked-days averages and ignores future days', () => {
  assert.deepEqual(summarizeMonth('2026-11', {}, '2026-12-10', '2026-12-10'), { total: 0, activeDays: 0, trackedDays: 0, average: 0 });
  const totals = { '2026-12-10': 60 * MIN, '2026-12-11': 99 * MIN };
  const summary = summarizeMonth('2026-12', totals, '2026-12-10', '2026-12-09');
  assert.equal(summary.total, 60 * MIN);
  assert.equal(summary.trackedDays, 2);
  assert.equal(summary.average, 30 * MIN);
  assert.equal(summary.activeDays, 1);
});

test('statistics keep existing panels and add the localized usage section', () => {
  const screen = file('app/statistics.tsx');
  for (const key of ['uiDayStreak', 'uiLongestStreak', 'uiJournalPages', 'uiLast30Days', 'uiCompletedTasksLabel', 'uiWordCollectionLabel', 'contentActivity']) assert.match(screen, new RegExp(key, 'u'));
  assert.match(screen, /<UsageActivity \/>/u);
  assert.match(file('src/localization/catalog.ts'), /appUsage: \["Қосымшадағы белсенділік"/u);
  assert.doesNotMatch(file('src/components/UsageActivity.tsx'), /#2[0-9a-f]a44e|#40c463|#216e39/iu); // no GitHub greens
});

// ---------- Task 2: task sheet ----------

test('keyboard overlap is measured against the sheet position and never applied twice', () => {
  const frame = { y: 0, height: 800 };
  assert.equal(keyboardOverlap(frame, null, 800, 24, true), 0);
  assert.equal(keyboardOverlap(frame, { screenY: 500, height: 276 }, 800, 24, true), 300);
  assert.equal(keyboardOverlap(frame, { screenY: 500, height: 276 }, 800, 24, false), 300);
  // Window already resized above the keyboard: nothing more to add.
  assert.equal(keyboardOverlap({ y: 0, height: 500 }, { screenY: 500, height: 276 }, 800, 24, true), 0);
  // Missing screenY still works from the reported height plus navigation bar.
  assert.equal(keyboardOverlap(frame, { screenY: 0, height: 276 }, 800, 24, true), 300);
  assert.equal(keyboardOverlap(frame, { screenY: 10, height: 790 }, 800, 0, true), 640);
});

test('task sheet height is tall when idle and uses the space above the keyboard when typing', () => {
  assert.equal(sheetHeight(800, 0, 24), 576);
  assert.equal(sheetHeight(600, 0, 24), 460);
  assert.equal(sheetHeight(500, 0, 24), 460);
  assert.equal(sheetHeight(800, 300, 24), 464);
  assert.equal(sheetHeight(0, 0, 24), 0);
});

test('planner task form uses the keyboard-aware sheet with reachable Save and Cancel for create and edit', () => {
  const planner = file('app/(tabs)/planner.tsx');
  assert.match(planner, /<KeyboardSheet visible=\{modal\} title=\{editing \? t\('editTask'\) : t\('newTask'\)\}/u);
  assert.match(planner, /footer=\{<><PrimaryButton secondary title=\{t\('cancel'\)\} onPress=\{closeForm\}/u);
  assert.match(planner, /setDiscard\(true\)/u);
  assert.match(planner, /<TimeControl value=\{time\} change=\{setTime\} \/>/u);
  assert.doesNotMatch(planner, /<LumiDialog visible=\{modal/u);
  const sheet = file('src/components/KeyboardSheet.tsx');
  assert.match(sheet, /hardwareBackPress/u);
  assert.match(sheet, /keyboardShouldPersistTaps="handled"/u);
  assert.match(sheet, /useSafeAreaInsets/u);
  assert.match(file('app/(tabs)/_layout.tsx'), /sheetOpen \? \{ display: 'none'(?: as const)? \}/u);
});
