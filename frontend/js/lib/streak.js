import { t } from './strings.js';

/** The sentence under the streak number. */
export function streakNote(days, language = 'english') {
  if (!days) return t('streak.none', language);
  if (days === 1) return t('streak.first', language);
  return t('streak.many', language, { n: days });
}
