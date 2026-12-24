// The weekly report as a picture, drawn on a canvas in the app's own colours, to share or save.
import { dayName, minutesText } from './study-format.js';

const WIDTH = 1080;
const HEIGHT = 1350;
const PAD = 84;

/** The lines of the picture, in order (pure, so it can be tested): [{text, style}]. */
export function weekLines(report, { t, language }) {
  const lines = [{ text: t('week.card'), style: 'label' }, { text: t('week.total', { time: minutesText(report.minutes, language) }), style: 'big' }];
  if (report.best_day) lines.push({ text: t('week.best', { day: dayName(report.best_day.date, language, 'long'), time: minutesText(report.best_day.minutes, language) }), style: 'soft' });
  for (const s of report.subjects.slice(0, 5)) {
    const change = s.change === null ? '' : ` · ${t('week.points', { change: s.change > 0 ? `+${s.change}` : String(s.change) })}`;
    lines.push({ text: `${s.name || t('study.other')}: ${minutesText(s.minutes, language)}${change}`, style: 'row' });
  }
  if (report.cleared_count) lines.push({ text: t('week.cleared', { n: report.cleared_count }), style: 'soft' });
  if (report.answers) lines.push({ text: t('week.answers', { n: report.answers, ok: report.correct }), style: 'soft' });
  return lines;
}

function draw(canvas, report, words) {
  const css = getComputedStyle(document.documentElement);
  const colour = (name) => css.getPropertyValue(name).trim();
  const serif = colour('--font-serif') || 'serif';
  const mono = colour('--font-mono') || 'monospace';
  const styles = {   // gap: from this line's baseline to the next one's; the fullest report still ends above the bars
    label: { font: `500 34px ${mono}`, color: colour('--ink-3'), gap: 120 },
    big: { font: `400 96px ${serif}`, color: colour('--ink'), gap: 110 },
    soft: { font: `400 36px ${serif}`, color: colour('--ink-2'), gap: 60 },
    row: { font: `400 44px ${serif}`, color: colour('--ink'), gap: 70 },
  };
  const c = canvas.getContext('2d');
  c.fillStyle = colour('--bg');
  c.fillRect(0, 0, WIDTH, HEIGHT);
  // seven bars for the week, the best day darkest
  const top = Math.max(1, ...report.days.map((d) => d.minutes));
  const barWidth = (WIDTH - 2 * PAD) / 7;
  report.days.forEach((d, i) => {
    const height = Math.round((d.minutes / top) * 260);
    c.fillStyle = colour(d.date === report.best_day?.date ? '--terracotta' : '--ochre');
    c.fillRect(PAD + i * barWidth + 12, HEIGHT - 200 - height, barWidth - 24, Math.max(height, 4));
    c.fillStyle = colour('--ink-3');
    c.font = `500 28px ${mono}`;
    c.textAlign = 'center';
    c.fillText(dayName(d.date, words.language, 'short'), PAD + i * barWidth + barWidth / 2, HEIGHT - 150);
  });
  c.textAlign = 'left';
  let y = 130;
  for (const line of weekLines(report, words)) {
    const style = styles[line.style];
    c.font = style.font;
    c.fillStyle = style.color;
    c.fillText(line.text, PAD, y, WIDTH - 2 * PAD);
    y += style.gap;
  }
  c.fillStyle = colour('--terracotta');
  c.font = `italic 400 52px ${serif}`;
  c.fillText('Eklavya', PAD, HEIGHT - 70);
}

/** Share the picture (phones) or save it as a file. Resolves 'shared', 'saved' or null (the student closed the share sheet). */
export async function shareWeek(report, words) {
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  draw(canvas, report, words);
  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), 'image/png'));
  const file = new File([blob], `eklavya-week-${report.from}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; } catch (err) { if (err?.name === 'AbortError') return null; }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return 'saved';
}
