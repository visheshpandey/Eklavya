import { useEffect, useRef, useState } from 'react';
import { notifier, sound } from '../core.js';
import { saveSound } from '../../js/lib/sound.js';
import { createInstaller } from '../../js/lib/install.js';
import { isLite, setLite } from '../../js/motion/env.js';
import { actions, showView, store } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectLanguage, selectTheme, selectToday, selectView } from '../../js/state/selectors.js';
import { applyTheme, nextTheme, saveTheme } from '../../js/lib/theme.js';
import { saveLanguage } from '../../js/lib/language.js';
import { loadTutor, saveTutor } from '../../js/lib/tutor.js';
import { plainCount } from '../../js/lib/progress-text.js';
import { streakNote } from '../../js/lib/streak.js';
import { Icon } from './Icon.jsx';
import { TimerPill } from './StudyTimer.jsx';
import { TABS } from '../tabs.js';

const THEME_ICON = { system: 'desktop', light: 'sun', dark: 'moon' };
const THEME_LABEL = { system: 'follow system', light: 'light', dark: 'dark' };

/** The top bar: where you are, tutor language, the settings menu (tutor, theme) and the phone's streak chip. */
export function TopBar({ onAccount, onSearch, onSignIn, onTour, signedIn }) {
  const [soundOn, setSoundOn] = useState(sound.isOn());
  const [installable, setInstallable] = useState(false);
  const installer = useRef(null);
  useEffect(() => { installer.current = createInstaller({ onAvailable: setInstallable }); }, []);
  const view = useSelector(selectView);
  const theme = useSelector(selectTheme);
  const today = useSelector(selectToday);
  const language = useSelector(selectLanguage);
  const { t } = useT();
  const [menu, setMenu] = useState(false);
  const [streak, setStreak] = useState(false);
  const [tutor, setTutor] = useState(loadTutor());
  const days = today?.streak ?? 0;
  const week = today?.week ?? Array(7).fill(false);

  useEffect(() => {   // the settings page shows the same choices: each follows the other
    const same = () => { setTutor(loadTutor()); setSoundOn(sound.isOn()); };
    document.addEventListener('eklavya:prefs', same);
    return () => document.removeEventListener('eklavya:prefs', same);
  }, []);
  useEffect(() => { applyTheme(theme); saveTheme(theme); }, [theme]);
  useEffect(() => { saveLanguage(language); }, [language]);
  useEffect(() => { setMenu(false); setStreak(false); }, [view]);
  useEffect(() => {
    const away = (event) => {
      if (!event.target.closest('#topMenu, #btnMore')) setMenu(false);
      if (!event.target.closest('#streakSheet, #btnStreak')) setStreak(false);
    };
    const esc = (event) => { if (event.key === 'Escape') { setMenu(false); setStreak(false); } };
    document.addEventListener('click', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', away); document.removeEventListener('keydown', esc); };
  }, []);

  const crumb = t(view === 'settings' ? 'set.title' : TABS.find((tab) => tab.view === view)?.label ?? 'tab.today');
  return (
    <>
      <header className="top">
        <span className="mono brand-top">Eklavya / <b>{crumb}</b></span>
        <TimerPill />   {/* beside the name, not among the buttons: a phone has no room left in that row */}
        <div className="topacts">
          <label className="visually-hidden" htmlFor="lang">Tutor language</label>
          <select id="lang" className="select" value={language} onChange={(event) => store.dispatch(actions.languageChanged(event.target.value))}>
            <option value="hinglish">Hinglish</option>
            <option value="english">English</option>
            <option value="hindi" lang="hi">हिन्दी</option>
          </select>
          <div id="topMenu" className={`topmenu${menu ? ' open' : ''}`} role="group" aria-label="Settings">
            <button className="btn btn-secondary" id="soundBtn" type="button" aria-pressed={soundOn} onClick={() => { sound.set(!soundOn); saveSound(!soundOn); setSoundOn(!soundOn); if (!soundOn) sound.pageTurn(); document.dispatchEvent(new CustomEvent('eklavya:prefs')); }}><span className="sound-label">{t(soundOn ? 'top.soundOn' : 'top.soundOff')}</span></button>
            <label className="menu-label" htmlFor="tutor">{t('pg.tutorPersona')}</label>
            <select id="tutor" className="select" value={tutor} onChange={(event) => { setTutor(event.target.value); saveTutor(event.target.value); document.dispatchEvent(new CustomEvent('eklavya:prefs')); }}>
              <option value="mentor">{t('pg.mentor')}</option>
              <option value="senior">{t('pg.senior')}</option>
            </select>
            <span className="menu-label">{t('pg.display')}</span>
            <button className="icon-btn" type="button" onClick={() => store.dispatch(actions.themeChanged(nextTheme(theme)))}
              aria-label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[nextTheme(theme)]}.`} title={`Theme: ${THEME_LABEL[theme]}`}>
              <Icon name={THEME_ICON[theme]} />
            </button>
            <hr className="menu-rule" />
            <button className="menu-item" type="button" id="menuSettings" onClick={() => { setMenu(false); showView('settings'); }}>{t('set.all')}</button>
            <a className="menu-item" href="/help.html" target="_blank" rel="noopener">{t('set.help')}</a>
            <a className="menu-item" href="/terms.html" target="_blank" rel="noopener">{t('set.terms')}</a>
            {installable && <button className="menu-item" type="button" onClick={async () => { setMenu(false); if (await installer.current.install() === 'accepted') notifier.success('Eklavya is on your home screen.'); }}>{t('pg.install')}</button>}
            <button className="menu-item" type="button" onClick={() => { setMenu(false); onTour(); }}>{t('pg.tour')}</button>
            <button className="menu-item" type="button" onClick={() => { setLite(!isLite()); location.reload(); }}>{t(isLite() ? 'top.liteOn' : 'top.liteOff')}</button>
            {!signedIn && <button className="menu-item" type="button" onClick={() => { setMenu(false); onSignIn(); }}>{t('top.signInCreate')}</button>}
            <a className="menu-item" href="/privacy.html" target="_blank" rel="noopener">{t('top.privacy')}</a>
          </div>
          <button id="btnStreak" className={`streak-chip${days > 0 ? ' is-on' : ''}`} type="button" aria-expanded={streak} aria-controls="streakSheet"
            aria-label={`Learning streak: ${days} day${days === 1 ? '' : 's'}`} onClick={() => setStreak(!streak)}>
            <Icon name="fire" size={18} /><b className="tnum">{days}</b>
          </button>
          <button id="btnMore" className="icon-btn" type="button" aria-expanded={menu} aria-controls="topMenu" aria-label="Settings: tutor, language, display"
            onClick={() => setMenu(!menu)}><span aria-hidden="true" style={{ fontSize: 22, lineHeight: 1 }}>⋯</span></button>
          {!signedIn && <button id="btnSignIn" className="btn btn-primary" type="button" onClick={onSignIn}>{t('top.signIn')}</button>}
          <button className="icon-btn top-account" hidden={!signedIn} type="button" aria-label="Account" onClick={onAccount}><Icon name="user" size={18} /></button>
          <button className="btn btn-secondary" type="button" aria-label={t('cmd.trigger')} aria-keyshortcuts="Control+K Meta+K" onClick={onSearch}>
            <Icon name="magnifying-glass" size={16} /><span className="cmd-trigger-text">{t('cmd.search')}</span>
            <kbd aria-hidden="true">{/Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
        </div>
      </header>
      <div id="streakSheet" className="streak-sheet" role="dialog" aria-label="Learning streak" hidden={!streak}>
        <span className="mono">{t('pg.streak')}</span>
        <strong className="tnum"><span>{plainCount(days)}</span> <small>{days === 1 ? 'day' : 'days'}</small></strong>
        <p>{streakNote(days, language)}</p>
        <div className="week" aria-hidden="true">{week.map((on, i) => <i key={i} className={on ? 'on' : undefined} />)}</div>
      </div>
    </>
  );
}
