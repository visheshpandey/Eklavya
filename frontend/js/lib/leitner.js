// Leitner box timing shown on the rating buttons.
const INTERVALS = ['today', '1 day', '3 days', '7 days', '14 days', '30 days'];   // days until a card in box 0..5 comes back

const nextBox = (box, value) => (value === 'known' ? Math.min(box + 1, 5) : value === 'hard' ? Math.max(box - 1, 0) : 0);

/** When a card rated `value` comes back (shown on the rating buttons). */
export const comesBack = (box, value) => (value === 'again' ? '<1 min' : INTERVALS[nextBox(Math.min(5, box ?? 0), value)]);
