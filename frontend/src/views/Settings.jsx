// Settings, for guests too: who you are, how Eklavya looks and talks, the daily target, and your data.
import { useEffect, useState } from 'react';
import { actions, backend, notifier, sound, store } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectLanguage, selectTheme } from '../../js/state/selectors.js';
import { saveSound } from '../../js/lib/sound.js';
import { loadTutor, saveTutor } from '../../js/lib/tutor.js';
import { isSignedIn, saveGuestToken } from '../../js/lib/session.js';
import { clearOffline } from '../../js/lib/offline.js';
import { clearStudy } from '../../js/lib/study-timer.js';
import { minutesText } from '../../js/lib/study-format.js';
import { summaryStore, useSummary } from '../study.js';
import { Icon } from '../ui/Icon.jsx';
import { FieldSelect } from '../ui/Onboarding.jsx';

const GOALS = [30, 45, 60, 90, 120, 180, 240, 300, 360];
const changed = () => document.dispatchEvent(new CustomEvent('eklavya:prefs'));

function About() {
  const { t } = useT();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { backend.profile().then(setForm).catch((e) => notifier.error(e)); }, []);
  if (!form) return <p className="hint">{t('set.loading')}</p>;
  const field = (key, max) => ({ value: form[key], maxLength: max, onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try { await backend.saveProfile(form.course, form.semester, { name: form.name, field: form.field, likes: form.likes }); notifier.success(t('set.saved')); } catch (e) { notifier.error(e); }
    setBusy(false);
  };
  return (
    <form className="set-stack" onSubmit={save}>
      <label className="auth-field" htmlFor="set-name"><span>{t('set.name')}</span><input id="set-name" className="field" autoComplete="name" {...field('name', 60)} /></label>
      <label className="auth-field" htmlFor="set-course"><span>{t('set.course')}</span><input id="set-course" className="field" placeholder={t('set.courseHint')} {...field('course', 60)} /></label>
      <label className="auth-field" htmlFor="set-year"><span>{t('set.year')}</span><input id="set-year" className="field" {...field('semester', 20)} /></label>
      <label className="auth-field" htmlFor="set-field"><span>{t('field.label')}</span><FieldSelect id="set-field" value={form.field} onChange={(field) => setForm({ ...form, field })} /></label>
      <label className="auth-field" htmlFor="set-likes"><span>{t('set.likes')}</span><input id="set-likes" className="field" placeholder={t('set.likesHint')} {...field('likes', 80)} /></label>
      <button className="btn btn-primary" type="submit" disabled={busy}>{t('edit.save')}</button>
    </form>
  );
}

export default function Settings() {
  const { t, language } = useT();
  const lang = useSelector(selectLanguage);
  const theme = useSelector(selectTheme);
  const summary = useSummary();
  const [tutor, setTutor] = useState(loadTutor());
  const [soundOn, setSoundOn] = useState(sound.isOn());
  const [erasing, setErasing] = useState(false);
  const [busy, setBusy] = useState(false);
  const signedIn = isSignedIn();
  const goal = summary?.goal_minutes ?? 60;
  useEffect(() => { summaryStore.refresh(); }, []);
  useEffect(() => {
    const same = () => { setTutor(loadTutor()); setSoundOn(sound.isOn()); };
    document.addEventListener('eklavya:prefs', same);
    return () => document.removeEventListener('eklavya:prefs', same);
  }, []);

  const download = async () => {
    setBusy(true);
    try {
      const data = await backend.exportData();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      link.download = 'eklavya-my-data.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (e) { notifier.error(e); }
    setBusy(false);
  };
  const erase = async () => {   // guests only: everything goes now, and this browser starts again as a new guest
    setBusy(true);
    try {
      await backend.eraseGuest();
      saveGuestToken(null);
      clearOffline();
      clearStudy();
      location.reload();
    } catch (e) { notifier.error(e); setBusy(false); }
  };

  return (
    <section id="panel-settings" className="panel settings" aria-labelledby="h-settings">
      <h1 className="page-title" id="h-settings"><span>{t('set.title')}</span><em>{t('punct.stop')}</em></h1>

      <section className="block" aria-labelledby="set-you"><h2 id="set-you">{t('set.you')}</h2><About /></section>

      <section className="block" aria-labelledby="set-app"><h2 id="set-app">{t('set.app')}</h2>
        <div className="set-stack">
          <label className="auth-field" htmlFor="set-lang"><span>{t('set.language')}</span>
            <select id="set-lang" className="select" value={lang} onChange={(e) => store.dispatch(actions.languageChanged(e.target.value))}>
              <option value="hinglish">Hinglish</option><option value="english">English</option><option value="hindi" lang="hi">हिन्दी</option>
            </select></label>
          <label className="auth-field" htmlFor="set-tutor"><span>{t('pg.tutorPersona')}</span>
            <select id="set-tutor" className="select" value={tutor} onChange={(e) => { setTutor(e.target.value); saveTutor(e.target.value); changed(); }}>
              <option value="mentor">{t('pg.mentor')}</option><option value="senior">{t('pg.senior')}</option>
            </select></label>
          <label className="auth-field" htmlFor="set-theme"><span>{t('set.theme')}</span>
            <select id="set-theme" className="select" value={theme} onChange={(e) => store.dispatch(actions.themeChanged(e.target.value))}>
              <option value="system">{t('set.themeSystem')}</option><option value="light">{t('set.themeLight')}</option><option value="dark">{t('set.themeDark')}</option>
            </select></label>
          <label className="switch-row"><input type="checkbox" role="switch" checked={soundOn} onChange={(e) => { sound.set(e.target.checked); saveSound(e.target.checked); setSoundOn(e.target.checked); changed(); }} /><span><strong>{t('set.sound')}</strong></span></label>
          <label className="auth-field" htmlFor="set-goal"><span>{t('set.goal')}</span>
            <select id="set-goal" className="select" value={goal} onChange={async (e) => { try { summaryStore.set(await backend.setStudyGoal(Number(e.target.value))); } catch (err) { notifier.error(err); } }}>
              {[...new Set([...GOALS, goal])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{minutesText(m, language)}</option>)}
            </select></label>
        </div>
      </section>

      <section className="block" aria-labelledby="set-account"><h2 id="set-account">{t('set.account')}</h2>
        <p className="hint">{t(signedIn ? 'set.accountSigned' : 'set.accountGuest')}</p>
        <button className="btn btn-secondary" type="button" onClick={() => document.dispatchEvent(new CustomEvent('eklavya:account'))}><Icon name="user" size={16} />{t(signedIn ? 'set.openAccount' : 'top.signInCreate')}</button>
      </section>

      <section className="block" aria-labelledby="set-data"><h2 id="set-data">{t('set.data')}</h2>
        <p className="hint">{t('set.downloadHint')}</p>
        <button className="btn btn-secondary" type="button" disabled={busy} onClick={download}><Icon name="upload-simple" size={16} />{t('set.download')}</button>
        {signedIn ? <p className="hint">{t('set.deleteSigned')}</p> : erasing ? (
          <div className="set-erase" role="group">
            <p>{t('set.eraseAsk')}</p>
            <button className="btn btn-danger" type="button" disabled={busy} onClick={erase}>{t('edit.yesDelete')}</button>
            <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => setErasing(false)}>{t('lib.cancel')}</button>
          </div>
        ) : <button className="btn btn-danger-quiet" type="button" onClick={() => setErasing(true)}>{t('set.erase')}</button>}
      </section>

      <p className="set-links"><a href="/help.html" target="_blank" rel="noopener">{t('set.help')}</a><a href="/terms.html" target="_blank" rel="noopener">{t('set.terms')}</a><a href="/privacy.html" target="_blank" rel="noopener">{t('top.privacy')}</a></p>
    </section>
  );
}
