import { useSelector, useT } from '../hooks.js';
import { selectToday } from '../../js/state/selectors.js';
import { plainCount } from '../../js/lib/progress-text.js';
import { streakNote } from '../../js/lib/streak.js';
import { getUser, isSignedIn } from '../../js/lib/session.js';
import { showView } from '../core.js';
import { Icon } from './Icon.jsx';
import { initialOf } from '../../js/lib/greeting.js';
import { Tabs } from './Tabs.jsx';

/** The left rail: brand, the section tabs, the streak card with the last seven days, and the account chip. */
export function Rail({ onAccount }) {
  const today = useSelector(selectToday);
  const { t, language } = useT();
  const days = today?.streak ?? 0;
  const week = today?.week ?? Array(7).fill(false);
  const me = getUser();
  const signedIn = isSignedIn();
  return (
    <aside className="rail">
      <div className="brand">
        <span className="logo" aria-hidden="true">e</span>
        <div><b translate="no">eklavya</b><span className="mono">{t('brand.tag')}</span></div>
      </div>
      <Tabs />
      <div className="streakcard">
        <span className="mono">{t('rail.streak')}</span>
        <strong className="tnum"><span>{plainCount(days)}</span> <small>{t(days === 1 ? 'streak.day' : 'streak.days')}</small></strong>
        <p>{streakNote(days, language)}</p>
        <div className="week" role="img" aria-label={`Active ${week.filter(Boolean).length} of the last 7 days`}>
          {week.map((on, i) => <i key={i} className={on ? 'on' : undefined} />)}
        </div>
      </div>
      <button className="btn btn-quiet btn-sm rail-settings" type="button" onClick={() => showView('settings')}><Icon name="user" size={16} />{t('set.title')}</button>
      <button className="me" type="button" onClick={onAccount}>
        <span className="av" aria-hidden="true">{initialOf(signedIn ? me?.name : '')}</span>
        <span><b>{signedIn ? (me?.name || t('rail.account')) : t('top.signIn')}</b><small>{signedIn ? (me?.email ?? t('rail.signedIn')) : t('rail.guest')}</small></span>
      </button>
    </aside>
  );
}
