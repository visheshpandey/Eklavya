// Study without internet: the last copy of the flashcards and revision sheets stays on the phone, and card ratings made offline are
// sent when the network is back. Everything is cleared on sign-out. Plain functions over a storage object, so they are tested without a browser.

const PREFIX = 'eklavya.offline.';
const CARDS = `${PREFIX}cards`;
const DECK = `${PREFIX}deck`;
const SHEETS = `${PREFIX}sheets`;
const QUEUE = `${PREFIX}ratings`;
const MAX_QUEUE = 500;

const store = (storage) => storage ?? globalThis.localStorage;

function read(key, fallback, storage) {
  try { const raw = store(storage)?.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}

function write(key, value, storage) {
  try { store(storage)?.setItem(key, JSON.stringify(value)); return true; } catch { return false; }   // storage full or blocked: offline is a bonus
}

/** True for a failure caused by having no network (not a server answer), so the saved copy may stand in. */
export const isOfflineError = (err) => err?.code === 'network' || (typeof navigator !== 'undefined' && navigator.onLine === false);

export const saveCards = (cards, storage) => write(CARDS, { at: Date.now(), cards }, storage);
export const savedCards = (storage) => read(CARDS, { cards: [] }, storage).cards;

/** A card that is done for today leaves the saved copy, so reopening the app without internet does not ask it again. */
export const dropCard = (cardId, storage) => write(CARDS, { at: Date.now(), cards: savedCards(storage).filter((c) => c.id !== cardId) }, storage);

/** Every card (for the box counts and a practice round), next to the ones due today. */
export const saveDeck = (cards, storage) => write(DECK, { at: Date.now(), cards }, storage);
export const savedDeck = (storage) => read(DECK, { cards: [] }, storage).cards;

export const saveSheets = (subjectId, data, storage) => write(SHEETS, { ...read(SHEETS, {}, storage), [subjectId]: { at: Date.now(), data } }, storage);
export const savedSheets = (subjectId, storage) => read(SHEETS, {}, storage)[subjectId]?.data ?? null;

/** Remember a rating made offline: [{cardId, knew, hard, at}], oldest first, never more than MAX_QUEUE. */
export function queueRating(cardId, knew, hard = false, storage) {
  const queue = read(QUEUE, [], storage);
  queue.push({ cardId, knew: Boolean(knew), hard: Boolean(hard), at: Date.now() });
  return write(QUEUE, queue.slice(-MAX_QUEUE), storage);
}

export const pendingRatings = (storage) => read(QUEUE, [], storage);

/** Send the queued ratings in order with ``send(cardId, knew, hard)``. A rating that fails with no network stops the run and stays
 *  queued (with the rest); a rating the server rejects is dropped (its card is gone). Returns how many were sent. */
export async function flushRatings(send, storage) {
  const queue = read(QUEUE, [], storage);
  let sent = 0;
  for (const item of queue) {
    try { await send(item.cardId, item.knew, item.hard); sent += 1; } catch (err) {
      if (isOfflineError(err)) break;
      sent += 1;   // not a network problem: the server will not take it, so it must not block the rest
    }
  }
  write(QUEUE, queue.slice(sent), storage);
  return sent;
}

/** Forget everything kept for offline use (sign-out, delete account). */
export function clearOffline(storage) {
  const s = store(storage);
  if (!s) return;
  for (const key of [CARDS, DECK, SHEETS, QUEUE]) { try { s.removeItem(key); } catch { /* nothing to remove */ } }
}
