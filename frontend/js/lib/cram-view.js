// Pure helpers for the night-before-the-exam screen.

/** Minutes from now as "1:05" (hours:minutes). */
export const offsetClock = (minutes) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;

/** [{hour: 1, blocks: [...]}]: the plan's blocks grouped by the hour they start in, so the screen reads hour by hour. */
export function byHour(blocks = []) {
  const hours = [];
  for (const block of blocks) {
    const hour = Math.floor(block.start / 60) + 1;
    if (!hours.length || hours.at(-1).hour !== hour) hours.push({ hour, blocks: [] });
    hours.at(-1).blocks.push(block);
  }
  return hours;
}

/** Hours typed in a box: a number from 0.5 to 16 (a comma counts as a decimal point), or null. */
export function parseHours(text) {
  const value = Number(String(text ?? '').trim().replace(',', '.'));
  return Number.isFinite(value) && value >= 0.5 && value <= 16 ? value : null;
}
