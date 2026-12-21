// Saved state of the old guided demo. No screen uses it now; lib/session.js still clears its key when a new guest session starts.
const KEY = 'eklavya.guide';

export const GUIDE_STEPS = [
  { id: 'ask', title: 'Ask your notes', text: 'See an answer with the exact passage it came from.' },
  { id: 'talk', title: 'Talk to your mentor', text: 'Say or type something and get the mentor’s reply.' },
  { id: 'test', title: 'Test yourself', text: 'Answer three questions and reach the summary.' },
  { id: 'progress', title: 'See your progress', text: 'Every topic as a sphere: green strong, gold growing, terracotta weak.' },
];

const fresh = () => ({ open: false, min: false, dismissed: false, finished: false, done: {} });

/** The saved state: {open, min, dismissed, finished, done: {stepId: true}}. Pure, so it can be tested. */
export function readGuide(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY) || 'null');
    if (saved && typeof saved === 'object') {
      return { open: Boolean(saved.open), min: Boolean(saved.min), dismissed: Boolean(saved.dismissed), finished: Boolean(saved.finished), done: { ...(saved.done || {}) } };
    }
  } catch { /* fresh state */ }
  return fresh();
}
export function writeGuide(storage, state) {
  try { storage.setItem(KEY, JSON.stringify(state)); } catch { /* the ticks are lost on reload, which is fine */ }
}
export const doneCount = (state) => GUIDE_STEPS.filter((step) => state.done[step.id]).length;
export const allDone = (state) => doneCount(state) === GUIDE_STEPS.length;

/**
 * Should the card appear when something asks to open it? `force` is the student's own request (the menu item); anything the app does
 * by itself (after the demo loads) must not bring back a card the student closed, or one that has already said goodbye.
 */
export function canOpen(state, { force = false } = {}) {
  if (force) return true;
  return !state.dismissed && !state.finished;
}
