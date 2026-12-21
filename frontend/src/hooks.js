// React's way into the existing store: a component reads a slice with useSelector and re-renders only when that slice changes.
import { useCallback, useSyncExternalStore } from 'react';
import { store } from './core.js';
import { t } from '../js/lib/strings.js';
import { selectLanguage } from '../js/state/selectors.js';

export function useSelector(selector) {
  return useSyncExternalStore(store.subscribe, useCallback(() => selector(store.getState()), [selector]));
}

/** useT() gives translate(key, values) in the current interface language, and the language itself. */
export function useT() {
  const language = useSelector(selectLanguage);
  const translate = useCallback((key, values) => t(key, language, values), [language]);
  return { t: translate, language };
}
