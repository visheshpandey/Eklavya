// The study timer and the study record, shared by every screen. The timer's rules are in js/lib/study-timer.js.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { backend } from './core.js';
import { SUMMARY_KEY, createStudyTimer } from '../js/lib/study-timer.js';
import { studyOwner } from '../js/lib/session.js';

export const timer = createStudyTimer({ owner: studyOwner, send: (body) => backend.syncStudyTime(body) });

// today and this week, as the server last told it: kept on the phone so the card shows at once, even without internet
function readSummary() {
  try {
    const saved = JSON.parse(localStorage.getItem(SUMMARY_KEY) ?? 'null');
    return saved?.owner === studyOwner() ? saved.data : null;
  } catch { return null; }
}
let summary = readSummary();
const listeners = new Set();
export const summaryStore = {
  subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
  get: () => summary,
  set(data) {
    summary = data;
    try { localStorage.setItem(SUMMARY_KEY, JSON.stringify({ owner: studyOwner(), data })); } catch { /* not kept */ }
    listeners.forEach((f) => f());
  },
  async refresh() { try { summaryStore.set(await backend.studyTime()); } catch { /* the last copy stays */ } },
};

// send finished stretches, and tell groups whether the clock is running
let toldLive = null;
let busy = false;
let again = false;
export async function syncStudy() {
  if (busy) { again = true; return; }
  busy = true;
  try {
    const running = timer.get()?.phase === 'work';
    const live = running === toldLive || (toldLive === null && !running) ? null : running;
    const waiting = timer.queued().length > 0;
    if ((waiting || live !== null) && await timer.flush(live)) {
      if (live !== null) toldLive = live;
      if (waiting) await summaryStore.refresh();
    }
  } finally {
    busy = false;
    if (again) { again = false; syncStudy(); }
  }
}

export const useTimer = () => useSyncExternalStore(timer.subscribe, timer.get);
export const useSummary = () => useSyncExternalStore(summaryStore.subscribe, summaryStore.get);

/** The time now, updated each second while `ticking`. */
export function useNow(ticking) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!ticking) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);
  return now;
}

const say = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));
export const openFocusClock = () => say('eklavya:focus-clock');
export const finishSitting = (result) => say('eklavya:studied', result);
/** Stop the clock; after a very long stretch it asks first instead of counting hours nobody studied. */
export function stopSitting() {
  if (timer.overdue()) { say('eklavya:still-there'); return; }
  finishSitting(timer.stop());
}
