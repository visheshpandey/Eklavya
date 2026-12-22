import assert from 'node:assert/strict';
import test from 'node:test';
import { byHour, offsetClock, parseHours } from '../js/lib/cram-view.js';
import { clearOffline, dropCard, flushRatings, isOfflineError, pendingRatings, queueRating, saveCards, saveDeck, savedCards, savedDeck, saveSheets, savedSheets } from '../js/lib/offline.js';

const memory = () => { const data = new Map(); return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), size: () => data.size }; };

test('cram: minutes from now read as hours and minutes', () => {
  assert.equal(offsetClock(0), '0:00');
  assert.equal(offsetClock(65), '1:05');
});

test('cram: blocks group by the hour they start in', () => {
  const blocks = [{ start: 0 }, { start: 25 }, { start: 55 }, { start: 60 }, { start: 125 }];
  assert.deepEqual(byHour(blocks).map((h) => [h.hour, h.blocks.length]), [[1, 3], [2, 1], [3, 1]]);
});

test('cram: hours typed in the box', () => {
  assert.equal(parseHours('3'), 3);
  assert.equal(parseHours('2,5'), 2.5);
  for (const bad of ['', 'x', '0', '0.2', '17', null]) assert.equal(parseHours(bad), null);
});

test('offline: the last cards and sheets are kept and read back', () => {
  const s = memory();
  assert.deepEqual(savedCards(s), []);
  saveCards([{ id: 1 }], s);
  assert.deepEqual(savedCards(s), [{ id: 1 }]);
  assert.equal(savedSheets(7, s), null);
  saveSheets(7, { sheets: [1] }, s);
  saveSheets(8, { sheets: [2] }, s);
  assert.deepEqual(savedSheets(7, s), { sheets: [1] });
});

test('offline: ratings made offline are sent in order when the network is back, and what fails for lack of network stays queued', async () => {
  const s = memory();
  queueRating(1, true, false, s); queueRating(2, false, true, s); queueRating(3, true, false, s);
  assert.equal(pendingRatings(s).length, 3);
  const sent = [];
  let calls = 0;
  const count = await flushRatings(async (id) => { calls += 1; if (calls === 3) throw Object.assign(new Error('down'), { code: 'network' }); sent.push(id); }, s);
  assert.equal(count, 2);
  assert.deepEqual(sent, [1, 2]);
  assert.deepEqual(pendingRatings(s).map((r) => r.cardId), [3]);
  assert.equal(await flushRatings(async () => {}, s), 1);
  assert.deepEqual(pendingRatings(s), []);
});

test('offline: a rating the server rejects is dropped and does not block the rest', async () => {
  const s = memory();
  queueRating(1, true, false, s); queueRating(2, true, false, s);
  const got = [];
  await flushRatings(async (id) => { if (id === 1) throw new Error('404'); got.push(id); }, s);
  assert.deepEqual(got, [2]);
  assert.deepEqual(pendingRatings(s), []);
});

test('offline: signing out clears everything kept for offline use', () => {
  const s = memory();
  saveCards([{ id: 1 }], s); saveSheets(1, {}, s); queueRating(1, true, false, s);
  clearOffline(s);
  assert.equal(s.size(), 0);
});

test('offline: only a network failure counts as offline', () => {
  assert.equal(isOfflineError({ code: 'network' }), true);
  assert.equal(isOfflineError({ code: 'http' }), false);
});

test('offline: a card done for today leaves the saved copy but stays in the deck', () => {
  const s = memory();
  saveCards([{ id: 1 }, { id: 2 }], s); saveDeck([{ id: 1 }, { id: 2 }], s);
  dropCard(1, s);
  assert.deepEqual(savedCards(s), [{ id: 2 }]);
  assert.equal(savedDeck(s).length, 2);
  clearOffline(s);
  assert.deepEqual(savedDeck(s), []);
});
