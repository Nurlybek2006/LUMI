import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readCalendarActivity } from '../src/database/calendarActivity.ts';
import { migrations } from '../src/database/migrations.ts';
import { addLocalDays, nextReview } from '../src/utils/core.ts';

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON;');
  for (const migration of migrations) db.exec(migration.sql);
  return db;
}

test('SQLite migration creates indexed tables and enforces journal foreign keys', () => {
  const db = freshDb();
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name);
    for (const table of ['notebooks', 'entries', 'entry_blocks', 'media_assets', 'tasks', 'vocabulary_words', 'vocabulary_reviews', 'app_settings', 'activity_events']) assert.ok(tables.includes(table));
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map((row) => row.name);
    assert.ok(indexes.includes('idx_entries_date'));
    assert.ok(indexes.includes('idx_tasks_date'));
    const now = '2025-01-01T12:00:00.000Z';
    db.prepare('INSERT INTO notebooks(id,title,icon,theme_id,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('book', 'Diary', 'book', 'classic', 0, now, now);
    db.prepare('INSERT INTO entries(id,notebook_id,entry_date,title,content,blocks_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('entry', 'book', '2025-01-01', 'One', 'Thought', '[]', '[]', now, now);
    assert.throws(() => db.prepare('INSERT INTO entries(id,notebook_id,entry_date,title,content,blocks_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('entry-2', 'book', '2025-01-01', 'Two', 'Duplicate date', '[]', '[]', now, now));
    db.prepare('INSERT INTO entry_blocks(id,entry_id,block_order,block_type,payload_json) VALUES(?,?,?,?,?)').run('block', 'entry', 0, 'paragraph', '{"text":"Thought"}');
    db.prepare('DELETE FROM notebooks WHERE id=?').run('book');
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM entries').get()?.count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM entry_blocks').get()?.count, 0);
  } finally { db.close(); }
});

test('task completion and vocabulary review history persist in SQLite', () => {
  const db = freshDb();
  try {
    const now = '2025-02-01T12:00:00.000Z';
    db.prepare('INSERT INTO tasks(id,task_date,title,created_at) VALUES(?,?,?,?)').run('task-1', '2025-02-01', 'Read', now);
    db.prepare('UPDATE tasks SET completed=1 WHERE id=?').run('task-1');
    assert.equal(db.prepare('SELECT completed FROM tasks WHERE id=?').get('task-1')?.completed, 1);
    db.prepare('INSERT INTO vocabulary_words(id,source,translation,next_review,created_at) VALUES(?,?,?,?,?)').run('word-1', 'сәлем', 'hello', '2025-02-01', now);
    const schedule = nextReview('2025-02-01', 0, true);
    db.prepare('UPDATE vocabulary_words SET repetitions=?,next_review=? WHERE id=?').run(schedule.repetitions, schedule.date, 'word-1');
    db.prepare('INSERT INTO vocabulary_reviews(id,word_id,reviewed_at,remembered,repetition,next_review) VALUES(?,?,?,?,?,?)').run('review-1', 'word-1', '2025-02-01', 1, schedule.repetitions, schedule.date);
    assert.equal(db.prepare('SELECT next_review FROM vocabulary_words WHERE id=?').get('word-1')?.next_review, addLocalDays('2025-02-01', 1));
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM vocabulary_reviews').get()?.count, 1);
  } finally { db.close(); }
});

test('calendar range queries return only real SQLite journal entries and scheduled/completed tasks for selected dates', async () => {
  const db = freshDb();
  try {
    const now = '2024-02-29T12:00:00.000Z';
    db.prepare('INSERT INTO notebooks(id,title,icon,theme_id,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('calendar-diary', 'Күнделік', 'book', 'classic', 0, now, now);
    db.prepare('INSERT INTO entries(id,notebook_id,entry_date,title,content,blocks_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('calendar-entry', 'calendar-diary', '2024-02-29', 'Жазба', 'Мәтін', '[]', '[]', now, now);
    db.prepare('INSERT INTO tasks(id,task_date,title,completed,due_time,sort_order,created_at) VALUES(?,?,?,?,?,?,?)').run('calendar-open-task', '2024-02-29', 'Оқу', 0, '09:30', 0, now);
    db.prepare('INSERT INTO tasks(id,task_date,title,completed,due_time,sort_order,created_at) VALUES(?,?,?,?,?,?,?)').run('calendar-done-task', '2024-03-01', 'Жазу', 1, null, 0, now);
    const adapter = {
      async getAllAsync<T>(sql: string, ...params: string[]) { return db.prepare(sql).all(...params) as T[]; }
    } as Parameters<typeof readCalendarActivity>[0];
    const week = await readCalendarActivity(adapter, '2024-02-26', '2024-03-03');
    assert.equal(week['2024-02-29']?.entries[0]?.notebook_id, 'calendar-diary');
    assert.equal(week['2024-02-29']?.tasks[0]?.due_time, '09:30');
    assert.equal(week['2024-03-01']?.tasks[0]?.completed, 1);
    db.prepare('UPDATE tasks SET task_date=?,completed=1 WHERE id=?').run('2024-03-01', 'calendar-open-task');
    db.prepare('DELETE FROM tasks WHERE id=?').run('calendar-done-task');
    const march = await readCalendarActivity(adapter, '2024-03-01', '2024-03-31');
    assert.deepEqual(Object.keys(march), ['2024-03-01']);
    assert.deepEqual(march['2024-03-01']?.tasks.map(row => [row.id, row.completed]), [['calendar-open-task', 1]]);
  } finally { db.close(); }
});
test('reminder migration keeps existing times and copies no secrets or reminder opt-ins', () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const migration of migrations.filter(m => m.version < 7)) db.exec(migration.sql);
    db.prepare("INSERT INTO tasks(id,task_date,title,due_time,created_at) VALUES(?,?,?,?,?)").run('old','2026-12-01','Existing task','00:00','2026-11-30');
    db.exec(migrations.find(m => m.version===7)!.sql);
    assert.equal(db.prepare("SELECT due_time FROM tasks WHERE id='old'").get()?.due_time,'00:00');
    assert.equal(db.prepare("SELECT reminder_id FROM tasks WHERE id='old'").get()?.reminder_id,null);
    db.prepare('UPDATE tasks SET due_time=?,reminder_id=? WHERE id=?').run('23:59','lumi-task-old','old');
    assert.equal(db.prepare("SELECT due_time FROM tasks WHERE reminder_id='lumi-task-old'").get()?.due_time,'23:59');
    db.prepare("UPDATE tasks SET completed=1 WHERE id='old'").run();
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM tasks WHERE reminder_id IS NOT NULL AND completed=0').get()?.total,0);
  } finally { db.close(); }
});
