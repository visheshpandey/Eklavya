// The study timer. It runs on the phone: time is worked out from the moment a stretch started, so a closed tab, a sleeping phone or no
// internet lose nothing. Finished stretches wait in a queue until the server has them; each has its own id, so none is counted twice.
// Plain functions over a state object and a storage, so they are tested without a browser.
import { isOfflineError } from './offline.js';

export const STATE_KEY = 'eklavya.timer';
export const QUEUE_KEY = 'eklavya.timer.queue';
export const SUMMARY_KEY = 'eklavya.study.summary';   // the last today/week the server sent
export const MODES = {
  stopwatch: null,
  focus25: { work: 25 * 60_000, rest: 5 * 60_000 },
  focus50: { work: 50 * 60_000, rest: 10 * 60_000 },
};
export const FORGOT_MS = 3 * 60 * 60_000;   // a stopwatch running this long asks "Still studying?"
export const MIN_MS = 30_000;               // a shorter stretch is a slip of the finger, not study
const MAX_QUEUE = 500;
const GUEST = 'guest';

const store = (storage) => storage ?? globalThis.localStorage;
function read(key, fallback, storage) {
  try { const raw = store(storage)?.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}
function write(key, value, storage) {
  try { if (value == null) store(storage)?.removeItem(key); else store(storage)?.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
}
export const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** The stretch from state.startedAt to `end`, as a list (empty when too short to count). */
function stretch(state, end) {
  if (end - state.startedAt < MIN_MS) return [];
  return [{ id: state.id, owner: state.owner, start: new Date(state.startedAt).toISOString(), end: new Date(end).toISOString(),
    subject_id: state.subjectId ?? null, topic_id: state.topicId ?? null }];
}
/** Close the running work stretch at `end`: what it adds to the sitting and the focus round. */
function closeWork(state, end) {
  const finished = stretch(state, end);
  const ms = Math.max(0, end - state.startedAt);
  return { finished, doneMs: state.doneMs + (finished.length ? ms : 0), roundMs: state.roundMs + ms };
}

export function start({ mode = 'stopwatch', subjectId = null, topicId = null, label = '', owner = GUEST } = {}, now = Date.now(), makeId = newId) {
  return { phase: 'work', mode: mode in MODES ? mode : 'stopwatch', subjectId, topicId, label, owner,
    id: makeId(), startedAt: now, doneMs: 0, roundMs: 0, checkedAt: now };
}

export function pause(state, now) {
  if (state?.phase !== 'work') return { state, finished: [] };
  const { finished, doneMs, roundMs } = closeWork(state, now);
  return { state: { ...state, phase: 'paused', id: null, startedAt: null, doneMs, roundMs }, finished };
}

export function resume(state, now, makeId = newId) {
  if (state?.phase !== 'paused') return state;
  return { ...state, phase: 'work', id: makeId(), startedAt: now, checkedAt: now };
}

/** End the sitting. `studiedMs` is what was studied in it. */
export function stop(state, now) {
  if (!state) return { state: null, finished: [], studiedMs: 0 };
  if (state.phase !== 'work') return { state: null, finished: [], studiedMs: state.doneMs };
  const { finished, doneMs } = closeWork(state, now);
  return { state: null, finished, studiedMs: doneMs };
}

/** Focus mode moves on by itself: work ends exactly on time, a break follows, and then it waits for the student. */
export function advance(state, now) {
  const plan = state && MODES[state.mode];
  let next = state;
  let finished = [];
  let bell = null;
  if (plan && next.phase === 'work') {
    const left = plan.work - next.roundMs;
    if (now - next.startedAt >= left) {
      const end = next.startedAt + left;
      const closed = closeWork(next, end);
      finished = closed.finished;
      next = { ...next, phase: 'break', id: null, startedAt: end, doneMs: closed.doneMs, roundMs: 0 };
      bell = 'work-over';
    }
  }
  if (plan && next.phase === 'break' && now - next.startedAt >= plan.rest) {
    next = { ...next, phase: 'ready', startedAt: null };
    bell = 'break-over';
  }
  return { state: next, finished, bell };
}

/** Start the next focus round (also: skip the break). */
export function nextRound(state, now, makeId = newId) {
  if (state?.phase !== 'break' && state?.phase !== 'ready') return state;
  return { ...state, phase: 'work', id: makeId(), startedAt: now, roundMs: 0, checkedAt: now };
}

export const overdue = (state, now) => state?.phase === 'work' && state.mode === 'stopwatch' && now - state.checkedAt >= FORGOT_MS;
export const stillHere = (state, now) => (state ? { ...state, checkedAt: now } : state);

/** The student forgot to stop and says how long they really studied in this stretch. */
export function realTime(state, minutes, now) {
  if (state?.phase !== 'work') return stop(state, now);
  return stop(state, Math.min(now, state.startedAt + Math.max(0, minutes) * 60_000));
}

/** Throw away the running stretch (earlier stretches of the sitting are already saved and stay). */
export const throwAway = (state) => ({ state: null, finished: [], studiedMs: state?.doneMs ?? 0 });

/** Study time of this sitting so far. */
export const studiedMs = (state, now) => (state ? state.doneMs + (state.phase === 'work' ? Math.max(0, now - state.startedAt) : 0) : 0);

/** Focus mode's countdown (work left, break left); null for the stopwatch. */
export function remainingMs(state, now) {
  const plan = state && MODES[state.mode];
  if (!plan) return null;
  if (state.phase === 'work') return Math.max(0, plan.work - state.roundMs - (now - state.startedAt));
  if (state.phase === 'break') return Math.max(0, plan.rest - (now - state.startedAt));
  if (state.phase === 'paused') return Math.max(0, plan.work - state.roundMs);
  return 0;
}

/** "07:05", "1:02:09". */
export function clockText(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = String(Math.floor(total / 60) % 60).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${m}:${s}` : `${m}:${s}`;
}

/** Time studied today: the server's total, plus stretches still waiting to be sent, plus the running stretch (only what is after midnight). */
export function todayMs({ summary, state, queue = [], owner = GUEST }, now) {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const d = new Date(now);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const saved = summary?.date === day ? summary.today.minutes * 60_000 : 0;
  const unsent = queue.filter((s) => s.owner === owner || s.owner === GUEST)
    .reduce((sum, s) => sum + Math.max(0, Date.parse(s.end) - Math.max(Date.parse(s.start), midnight)), 0);
  const running = state?.phase === 'work' && state.owner === owner ? Math.max(0, now - Math.max(state.startedAt, midnight)) : 0;
  return saved + unsent + running;
}

export const queued = (storage) => read(QUEUE_KEY, [], storage);
export const enqueue = (items, storage) => {
  if (!items.length) return;
  const queue = queued(storage).filter((s) => !items.some((i) => i.id === s.id));
  write(QUEUE_KEY, [...queue, ...items].slice(-MAX_QUEUE), storage);
};

/**
 * Send this person's waiting stretches with `send({now, stretches, live})`. A signed-in student also sends what was timed as a guest.
 * Returns true when the server answered; offline (or a server problem) keeps everything for later.
 */
export async function flush(send, { owner = GUEST, now = Date.now(), live = null, storage } = {}) {
  const batch = queued(storage).filter((s) => s.owner === owner || s.owner === GUEST).slice(0, 200);
  if (!batch.length && live === null) return true;
  try {
    const body = { now: new Date(now).toISOString(), stretches: batch.map(({ owner: _owner, ...s }) => s) };
    if (live !== null) body.live = live;
    const res = await send(body);
    const gone = new Set([...(res?.saved ?? []), ...(res?.refused ?? [])]);
    write(QUEUE_KEY, queued(storage).filter((s) => !gone.has(s.id)), storage);
    return true;
  } catch (err) {
    if (!isOfflineError(err) && err?.status === 422) write(QUEUE_KEY, queued(storage).filter((s) => !batch.some((b) => b.id === s.id)), storage);   // the server will never take these
    return false;
  }
}

/**
 * The timer kept in storage, shared by every tab: each action first reads what another tab may have changed.
 * @param {object} deps  owner(): who is using the app now; send(body): the study-time endpoint
 */
export function createStudyTimer({ storage, now = () => Date.now(), makeId = newId, owner = () => GUEST, send } = {}) {
  let state = read(STATE_KEY, null, storage);
  let raw = JSON.stringify(state);
  const listeners = new Set();
  const changed = () => listeners.forEach((f) => f());

  function reload() {
    const next = read(STATE_KEY, null, storage);
    const text = JSON.stringify(next);
    if (text !== raw) { state = next; raw = text; changed(); }
    return state;
  }
  function save(next, finished = []) {
    enqueue(finished, storage);
    state = next;
    raw = JSON.stringify(next);
    write(STATE_KEY, next, storage);
    changed();
  }

  return {
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
    get: () => state,
    reload,
    start(options) { const current = reload(); if (current) save(null, stop(current, now()).finished); save(start({ ...options, owner: owner() }, now(), makeId)); },
    pause() { const r = pause(reload(), now()); save(r.state, r.finished); },
    resume() { save(resume(reload(), now(), makeId)); },
    stop() { const current = reload(); const r = stop(current, now()); save(r.state, r.finished); return { ...r, sitting: current }; },
    nextRound() { save(nextRound(reload(), now(), makeId)); },
    /** Once a second while running: focus mode may move on. Returns the bell to ring, if any. */
    tick() {
      const current = reload();
      const r = advance(current, now());
      if (r.state !== current) save(r.state, r.finished);
      return r.bell;
    },
    overdue: () => overdue(state, now()),
    stillHere() { save(stillHere(reload(), now())); },
    realTime(minutes) { const current = reload(); const r = realTime(current, minutes, now()); save(r.state, r.finished); return { ...r, sitting: current }; },
    throwAway() { const r = throwAway(reload()); save(r.state); },
    queued: () => queued(storage),
    flush: (live = null) => flush(send, { owner: owner(), now: now(), live, storage }),
    /** Sign-out: stop the clock and keep its time for this student's next visit. */
    end() { const current = reload(); if (current) save(null, stop(current, now()).finished); },
  };
}

/** Sign-out: stop a running clock (its time stays queued for this student's next visit) and forget their numbers. */
export function clearStudy(storage, now = Date.now()) {
  const state = read(STATE_KEY, null, storage);
  if (state) { enqueue(stop(state, now).finished, storage); write(STATE_KEY, null, storage); }
  write(SUMMARY_KEY, null, storage);
}
