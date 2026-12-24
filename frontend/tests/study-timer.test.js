// The study timer: time from the start moment, focus rounds, the forgotten stopwatch, the queue that sends each stretch once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FORGOT_MS, MODES, QUEUE_KEY, STATE_KEY, SUMMARY_KEY, advance, clearStudy, clockText, createStudyTimer, flush, overdue,
  remainingMs, studiedMs, start, stop, pause, resume, realTime, todayMs, queued } from '../js/lib/study-timer.js';

const MIN = 60_000;
const T0 = new Date(2026, 11, 16, 14, 0).getTime();   // a local afternoon
const ids = () => { let n = 0; return () => `id${++n}`; };
const memory = () => { const data = new Map(); return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data }; };

test('time is worked out from when it started, so a closed tab loses nothing', () => {
  const storage = memory();
  let now = T0;
  createStudyTimer({ storage, now: () => now, makeId: ids() }).start({ topicId: 3, label: 'DBMS' });
  now += 47 * MIN;   // the phone slept, the page was reopened
  const later = createStudyTimer({ storage, now: () => now, makeId: ids() });
  assert.equal(studiedMs(later.get(), now), 47 * MIN);
  const { studiedMs: total } = later.stop();
  assert.equal(total, 47 * MIN);
  assert.deepEqual(queued(storage).map((s) => [s.topic_id, Date.parse(s.end) - Date.parse(s.start), s.owner]), [[3, 47 * MIN, 'guest']]);
  assert.equal(storage.getItem(STATE_KEY), null);
});

test('pausing closes a stretch and the pause is not counted', () => {
  const makeId = ids();
  let state = start({}, T0, makeId);
  let r = pause(state, T0 + 10 * MIN);
  assert.equal(r.finished.length, 1);
  state = resume(r.state, T0 + 30 * MIN, makeId);
  r = stop(state, T0 + 35 * MIN);
  assert.equal(r.studiedMs, 15 * MIN);
  assert.equal(r.finished[0].id, 'id2');
});

test('a slip of the finger is not a study stretch', () => {
  assert.deepEqual(stop(start({}, T0, ids()), T0 + 5_000).finished, []);
});

test('focus: the round ends exactly on time, then a break, then it waits', () => {
  let state = start({ mode: 'focus25' }, T0, ids());
  assert.equal(advance(state, T0 + 24 * MIN).bell, null);
  let r = advance(state, T0 + 26 * MIN);
  assert.equal(r.bell, 'work-over');
  assert.equal(r.state.phase, 'break');
  assert.equal(Date.parse(r.finished[0].end) - Date.parse(r.finished[0].start), 25 * MIN);
  assert.equal(remainingMs(r.state, T0 + 26 * MIN), MODES.focus25.rest - MIN);
  r = advance(r.state, T0 + 31 * MIN);
  assert.equal(r.bell, 'break-over');
  assert.equal(r.state.phase, 'ready');
  // reopened much later: only the round counts, never the hours the app was closed
  r = advance(state, T0 + 6 * 60 * MIN);
  assert.equal(r.state.phase, 'ready');
  assert.equal(studiedMs(r.state, T0 + 6 * 60 * MIN), 25 * MIN);
});

test('focus: a pause keeps the rest of the round', () => {
  const makeId = ids();
  let state = start({ mode: 'focus25' }, T0, makeId);
  state = resume(pause(state, T0 + 20 * MIN).state, T0 + 60 * MIN, makeId);
  assert.equal(remainingMs(state, T0 + 60 * MIN), 5 * MIN);
  assert.equal(advance(state, T0 + 65 * MIN).state.phase, 'break');
});

test('a stopwatch left for three hours asks first, and the real time replaces it', () => {
  const state = start({}, T0, ids());
  assert.equal(overdue(state, T0 + FORGOT_MS - 1), false);
  assert.equal(overdue(state, T0 + FORGOT_MS), true);
  assert.equal(overdue(start({ mode: 'focus50' }, T0, ids()), T0 + FORGOT_MS), false);   // focus rounds stop by themselves
  const r = realTime(state, 40, T0 + 10 * FORGOT_MS);
  assert.equal(r.studiedMs, 40 * MIN);
  assert.equal(r.state, null);
});

test('the queue sends each stretch once, keeps it when offline, and drops what the server refuses', async () => {
  const storage = memory();
  let now = T0;
  const timer = createStudyTimer({ storage, now: () => now, makeId: ids() });
  timer.start(); now += 5 * MIN; timer.stop();
  timer.start(); now += 5 * MIN; timer.stop();
  const offline = async () => { throw Object.assign(new Error('no'), { code: 'network' }); };
  assert.equal(await flush(offline, { storage, now }), false);
  assert.equal(queued(storage).length, 2);
  const sent = [];
  const server = async (body) => { sent.push(body); return { saved: ['id1'], refused: ['id2'] }; };
  assert.equal(await flush(server, { storage, now, live: false }), true);
  assert.deepEqual(sent[0].stretches.map((s) => [s.id, 'owner' in s]), [['id1', false], ['id2', false]]);
  assert.equal(sent[0].live, false);
  assert.equal(queued(storage).length, 0);
});

test('a stretch goes up only with its own login; guest time comes along on signing in', async () => {
  const storage = memory();
  storage.setItem(QUEUE_KEY, JSON.stringify([{ id: 'a', owner: 'user:1' }, { id: 'b', owner: 'guest' }, { id: 'c', owner: 'user:2' }]));
  const sent = [];
  await flush(async (body) => { sent.push(...body.stretches.map((s) => s.id)); return { saved: sent }; }, { storage, owner: 'user:2' });
  assert.deepEqual(sent, ['b', 'c']);
  assert.deepEqual(queued(storage).map((s) => s.id), ['a']);
});

test('signing out stops the clock, keeps the time for later and forgets the numbers', () => {
  const storage = memory();
  createStudyTimer({ storage, now: () => T0, owner: () => 'user:7' }).start();
  storage.setItem(SUMMARY_KEY, '{}');
  clearStudy(storage, T0 + 9 * MIN);
  assert.equal(storage.getItem(STATE_KEY), null);
  assert.equal(storage.getItem(SUMMARY_KEY), null);
  assert.deepEqual(queued(storage).map((s) => s.owner), ['user:7']);
});

test('another tab changing the timer is picked up', () => {
  const storage = memory();
  let now = T0;
  const a = createStudyTimer({ storage, now: () => now, makeId: ids() });
  const b = createStudyTimer({ storage, now: () => now, makeId: ids() });
  a.start();
  now += 10 * MIN;
  assert.equal(b.reload().phase, 'work');
  b.stop();
  assert.equal(a.reload(), null);
  assert.equal(queued(storage).length, 1);
});

test("today's time: the server's total, plus unsent and running time after midnight", () => {
  const midnight = new Date(2026, 11, 16).getTime();
  const state = start({}, midnight - 20 * MIN, ids());   // running since 11:40 last night
  const queue = [{ id: 'q', owner: 'guest', start: new Date(midnight + 60 * MIN).toISOString(), end: new Date(midnight + 70 * MIN).toISOString() }];
  const summary = { date: '2026-12-16', today: { minutes: 30 } };
  assert.equal(todayMs({ summary, state, queue }, midnight + 90 * MIN), (30 + 10 + 90) * MIN);
  assert.equal(todayMs({ summary: { date: '2026-12-15', today: { minutes: 300 } }, state: null, queue: [] }, midnight + MIN), 0);
});

test('the clock reads minutes, then hours', () => {
  assert.equal(clockText(65_000), '01:05');
  assert.equal(clockText(3_726_000), '1:02:06');
});
