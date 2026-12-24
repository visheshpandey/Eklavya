// How study time is written on screen.
import { t } from './strings.js';

/** 45 -> "45 min", 120 -> "2 h", 200 -> "3 h 20 min". */
export function minutesText(minutes, language = 'english') {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return t('study.min', language, { m });
  if (!m) return t('study.hours', language, { h, n: h });
  return t('study.hoursMin', language, { h, m });
}

/** A day's name from "2026-12-16": "Wed", or "Wednesday" with style 'long', in the screen's language. */
export function dayName(iso, language = 'english', style = 'short') {
  return new Intl.DateTimeFormat(language === 'hindi' ? 'hi-IN' : 'en-GB', { weekday: style }).format(new Date(`${iso}T12:00:00`));
}

/** The browser's own date, "2026-12-16". */
export function isoDay(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
