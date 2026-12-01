import { countLabel, formatMessage, formatNumber } from '../src/localization/format.ts';
import { interfaceLabels } from '../src/localization/interfaceLabels.ts';
import { serviceLabels } from '../src/localization/serviceLabels.ts';
import { createHash } from 'node:crypto';
import { createPinCredentials } from '../src/services/pinCredentials.ts';
import { reminderDate, reminderTiming, parseTime, formatTime } from '../src/utils/taskTime.ts';
import { planReminders } from '../src/utils/reminderPlan.ts';
import { languages, translate, type Language } from '../src/localization/catalog.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { addLocalDays, isThemeId, localDate, longestStreak, nextReview, safeArchivePath, validateBackupManifest, wordCount, writingStreak } from '../src/utils/core.ts';
import { getTheme, themeIds } from '../src/themes/registry.ts';
import { paginateEntry } from '../src/utils/pagination.ts';
import type { Entry } from '../src/types/models.ts';

test('review scheduler uses a deterministic 1, 3, 7, 14, 30 day progression', () => {
  const expected = [1, 3, 7, 14, 30];
  let repetitions = 0; let date = '2025-02-01';
  for (const interval of expected) {
    const next = nextReview(date, repetitions, true);
    assert.equal(next.date, addLocalDays(date, interval));
    repetitions = next.repetitions; date = next.date;
  }
  assert.deepEqual(nextReview('2025-02-10', 4, false), { date: '2025-02-11', repetitions: 0 });
});

test('date and streak helpers keep local calendar dates stable', () => {
  assert.equal(addLocalDays('2025-03-08', 1), '2025-03-09');
  assert.equal(addLocalDays('2024-02-28', 1), '2024-02-29');
  assert.equal(localDate(new Date(2024, 0, 2, 23, 50)), '2024-01-02');
  assert.equal(writingStreak(['2025-01-02', '2025-01-03'], '2025-01-04'), 2);
  assert.equal(writingStreak(['2025-01-01', '2025-01-03'], '2025-01-03'), 1);
  assert.equal(longestStreak(['2025-01-01', '2025-01-02', '2025-01-04', '2025-01-05', '2025-01-06']), 3);
});

test('word counting and theme registry return actual derived values', () => {
  assert.equal(wordCount('  LUMI   жеке әлем  '), 3);
  assert.equal(wordCount('   '), 0);
  assert.equal(themeIds.length, 6);
  assert.ok(isThemeId('midnight'));
  assert.equal(isThemeId('unknown'), false);
  assert.equal(getTheme('midnight').page, '#282D37');
});

test('backup manifest rejects unsafe paths and unsupported formats', () => {
  assert.equal(safeArchivePath('media/a1.jpg'), true);
  assert.equal(safeArchivePath('../secret.db'), false);
  assert.equal(safeArchivePath('C:\\secret.db'), false);
  assert.equal(validateBackupManifest({ format: 'lumi-backup', version: 1, database: 'data.json', files: ['data.json', 'media/a1.jpg'], checksums: { 'data.json': 'a'.repeat(64), 'media/a1.jpg': 'b'.repeat(64) } }), true);
  assert.equal(validateBackupManifest({ format: 'lumi-backup', version: 7, database: 'data.json', files: ['data.json'], checksums: {} }), false);
  assert.equal(validateBackupManifest({ format: 'lumi-backup', version: 1, database: 'data.json', files: ['../x'], checksums: {} }), false);
});

test('visual pagination adapts to layout without changing saved entry content', () => {
  const entry: Entry = {
    id: 'entry', notebookId: 'diary', date: '2025-05-01', title: 'Ұзын жазба', content: 'Көп сөз. '.repeat(900),
    blocks: [{ id: 'block-1', type: 'paragraph', text: 'Көп сөз. '.repeat(900) }, { id: 'block-2', type: 'image', uri: 'media/photo.jpg' }],
    mood: null, tags: [], createdAt: '2025-05-01T10:00:00.000Z', updatedAt: '2025-05-01T10:00:00.000Z'
  };
  const original = entry.blocks[0]?.text;
  const narrow = paginateEntry(entry, 260, 500, 'classic');
  const wide = paginateEntry(entry, 390, 760, 'classic');
  assert.ok(narrow.length > 1);
  assert.ok(wide.length <= narrow.length);
  assert.equal(entry.blocks[0]?.text, original);
  assert.equal(narrow.at(-1)?.blocks[0]?.type, 'image');
});
test('planner time control retains optional time and uses local calendar dates', () => {
  assert.deepEqual(parseTime('00:00'),{hour:0,minute:0});
  assert.equal(formatTime(23,59),'23:59');
  for (const invalid of [null,'','9:00','24:00','12:60']) assert.equal(parseTime(invalid),null);
  assert.throws(() => formatTime(-1,30));
  assert.equal(reminderDate('2025-02-30','09:04'),null);
  assert.equal(reminderDate('2026-12-01','00:00')?.getHours(),0);
});

test('reminders reconcile changed, missing, disabled and deleted tasks without duplication', () => {
  const task = {id:'x',reminder_id:'lumi-task-x',task_date:'2030-10-01',due_time:'09:00',title:'Test'};
  const scheduled = {identifier:task.reminder_id, fireAt:reminderDate(task.task_date,task.due_time)!.getTime(), body:task.title};
  assert.equal(planReminders([task],[],true,0).schedule.length,1);
  assert.deepEqual(planReminders([task],[scheduled],true,0),{schedule:[],cancel:[]});
  assert.equal(planReminders([{...task,due_time:'10:00'}],[scheduled],true,0).schedule.length,1);
  for (const result of [planReminders([], [scheduled],true,0),planReminders([task],[scheduled],false,0),planReminders([task],[scheduled],true,scheduled.fireAt)]) assert.deepEqual(result.cancel,[task.reminder_id]);
  assert.deepEqual(planReminders([], [{...scheduled,identifier:'daily'}],true,0).cancel,[]);
});

test('interface languages have translated navigation and an English fallback', () => {
  for (const code of Object.keys(languages) as Language[]) assert.ok(translate(code,'settings'));
  assert.equal(translate('fr','future'),translate('en','future'));
  assert.notEqual(translate('ru','future'),translate('en','future'));
});

test('count labels work when the runtime has no Intl.PluralRules', () => {
  const original = Object.getOwnPropertyDescriptor(Intl, 'PluralRules')!;
  Object.defineProperty(Intl, 'PluralRules', { ...original, value: undefined });
  try {
    const basicCounts = [0, 1, 2, 5];
    assert.equal(typeof Intl.PluralRules, 'undefined');
    assert.deepEqual(basicCounts.map(count => countLabel('kk', 'pages', count)), ['бет', 'бет', 'бет', 'бет']);
    assert.deepEqual(basicCounts.map(count => countLabel('ru', 'pages', count)), ['страниц', 'страница', 'страницы', 'страниц']);
    assert.deepEqual([11, 12, 14, 21, 22, 25, 1.5].map(count => countLabel('ru', 'pages', count)),
      ['страниц', 'страниц', 'страниц', 'страница', 'страницы', 'страниц', 'страниц']);
    for (const locale of ['en', 'fr', 'unsupported', null, undefined]) {
      assert.deepEqual(basicCounts.map(count => countLabel(locale, 'pages', count)), ['pages', 'page', 'pages', 'pages']);
    }
  } finally {
    Object.defineProperty(Intl, 'PluralRules', original);
  }
});

test('number formatting uses supported locales and works without Intl.NumberFormat', () => {
  assert.equal(formatNumber('fr', 1234.5), new Intl.NumberFormat('fr').format(1234.5));
  assert.equal(formatNumber('invalid_locale', 1234.5), '1,234.5');
  assert.equal(formatNumber(undefined, 1234.5), '1,234.5');
  const original = Object.getOwnPropertyDescriptor(Intl, 'NumberFormat')!;
  Object.defineProperty(Intl, 'NumberFormat', { ...original, value: undefined });
  try {
    assert.equal(formatNumber('ru', 1234.5), '1234.5');
    assert.equal(formatMessage('ru', 'pageNumber', 12), 'Страница 12');
  } finally {
    Object.defineProperty(Intl, 'NumberFormat', original);
  }
});
test('legacy PIN upgrade requires the entire original PIN and preserves biometrics', async () => {
  const digest = async (text:string) => createHash('sha256').update(text).digest('hex');
  const records = new Map([['lumi.pin.salt','old'],['lumi.pin.hash',await digest('old:123456')],['lumi.biometric.enabled','true']]);
  const store = {getItemAsync:async (k:string) => records.get(k) ?? null,setItemAsync:async(k:string,v:string)=>{records.set(k,v);},deleteItemAsync:async(k:string)=>{records.delete(k);}};
  let now=1000;
  const pin=createPinCredentials(store,()=> 'new-salt',digest,()=>now);
  assert.equal(await pin.legacyPin(),true);
  assert.equal((await pin.verifyPin('1234')).valid,false);
  assert.equal((await pin.verifyPin('123456')).valid,true);
  await assert.rejects(pin.setPin('123456'));
  const failing = createPinCredentials({...store,setItemAsync:async () => {throw new Error('storage full');}},()=> 'unused',digest);
  await assert.rejects(failing.setPin('9876'),/storage full/);
  assert.equal(await pin.legacyPin(),true);
  assert.equal((await pin.verifyPin('123456')).valid,true);
  await pin.setPin('0042');
  assert.equal(await pin.legacyPin(),false);
  assert.equal(await pin.biometricEnabled(),true);
  assert.equal(records.has('lumi.pin.hash'),false);
  assert.ok(![...records.values()].some(v=>v.includes('0042')));
  const failures=await Promise.all(Array.from({length:5},()=>pin.verifyPin('1111')));
  assert.equal(failures[4]?.waitSeconds,30);
  assert.equal((await pin.verifyPin('0042')).valid,false);
  now+=30_000;
  assert.equal((await pin.verifyPin('0042')).valid,true);
  await pin.removePin();
  assert.equal(await pin.hasPin(),false);
  assert.equal(await pin.biometricEnabled(),false);
  assert.equal((await pin.verifyPin('0042')).valid,false);
});
test('primary locales cover interface labels, service messages, and interpolated user text', () => {
  for (const row of Object.values({...interfaceLabels,...serviceLabels})) {
    for (const text of row) assert.ok(text.trim().length > 0);
    assert.equal(row.length,3);
  }
  const title='{1} $& 📒';
  for (const language of ['kk','ru','en','fr'] as const) {
    assert.ok(formatMessage(language,'editTaskHint',title).includes(title));
    assert.ok(formatMessage(language,'carryTasks',3,'2026-12-02').includes('2026-12-02'));
  }
});
test('local reminders keep the wall-clock time when the device time zone changes', () => {
  const saved = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Almaty';
    const before = reminderDate('2026-12-02','00:00')!;
    process.env.TZ = 'Europe/Berlin';
    const after = reminderDate('2026-12-02','00:00')!;
    assert.equal(after.getHours(),0);
    assert.notEqual(before.getTime(), after.getTime());
    assert.equal(reminderDate('2026-03-29','02:30'),null);
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});
test('an elapsed reminder does not prevent editing the original task', () => {
  const date = '2026-12-02';
  const now = reminderDate(date, '09:00')!.getTime();
  assert.equal(reminderTiming(date, '08:00', '08:00', now), 'elapsed');
  assert.equal(reminderTiming(date, '08:00', '07:00', now), 'invalid');
  assert.equal(reminderTiming(date, '08:00', undefined, now), 'invalid');
  assert.equal(reminderTiming(date, '', undefined, now), 'invalid');
  assert.equal(reminderTiming(date, '09:01', '08:00', now), 'upcoming');
});

test('PIN upgrade succeeds when legacy cleanup fails after the new credential is saved', async () => {
  const digest = async (value: string) => createHash('sha256').update(value).digest('hex');
  const records = new Map([['lumi.pin.salt', 'old'], ['lumi.pin.hash', await digest('old:123456')]]);
  const store = {
    getItemAsync: async (key: string) => records.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { records.set(key, value); },
    deleteItemAsync: async (key: string) => { if (key === 'lumi.pin.hash') throw new Error('cleanup failed'); records.delete(key); }
  };
  const pin = createPinCredentials(store, () => 'new', digest);
  await pin.setPin('8421');
  assert.equal(await pin.legacyPin(), false);
  assert.equal((await pin.verifyPin('8421')).valid, true);
  assert.equal((await pin.verifyPin('123456')).valid, false);
});
