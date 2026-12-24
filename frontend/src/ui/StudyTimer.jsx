// The study timer on screen: the card on Today, the small clock in the top bar, the full-screen clock, "Still studying?"
// and the quick questions after a sitting. Rules in js/lib/study-timer.js, shared state in ../study.js.
import { useEffect, useRef, useState } from 'react';
import { backend, notifier, session, showView, sound, startMode } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { finishSitting, openFocusClock, stopSitting, summaryStore, syncStudy, timer, useNow, useSummary, useTimer } from '../study.js';
import { selectDashboard } from '../../js/state/selectors.js';
import { studyOwner } from '../../js/lib/session.js';
import { MODES, STATE_KEY, clockText, remainingMs, studiedMs, todayMs } from '../../js/lib/study-timer.js';
import { dayName, isoDay, minutesText } from '../../js/lib/study-format.js';
import { CIRCUMFERENCE } from '../../js/lib/ring.js';
import { SESSION_MODE } from '../../js/lib/protocol.js';
import { Icon } from './Icon.jsx';

const PICK_KEY = 'eklavya.timer.pick';
const GOALS = [30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600];
const ASK_AFTER_MS = 5 * 60_000;   // a shorter sitting is not worth quick questions

/** The student's subjects with their topics, from the dashboard: [{id, name, topics: [{id, name, mastery}]}]. */
export function subjectsOf(mastery = []) {
  const out = new Map();
  for (const row of mastery) {
    if (!row.subject_id) continue;
    if (!out.has(row.subject_id)) out.set(row.subject_id, { id: row.subject_id, name: row.subject ?? row.document, topics: [] });
    out.get(row.subject_id).topics.push({ id: row.topic_id, name: row.topic_name, mastery: row.mastery_score });
  }
  return [...out.values()];
}

/** The topic to ask about after a sitting: the one studied, else the weakest of its subject. */
export function topicToAsk(sitting, mastery) {
  if (!sitting) return null;
  const subjects = subjectsOf(mastery);
  if (sitting.topicId) return subjects.flatMap((s) => s.topics).find((x) => x.id === sitting.topicId) ?? null;
  const topics = subjects.find((s) => s.id === sitting.subjectId)?.topics ?? [];
  return [...topics].sort((a, b) => a.mastery - b.mastery)[0] ?? null;
}

export function quickTest(topicId) {
  showView('study');
  session.useText();   // three typed questions, no voice minutes
  startMode(SESSION_MODE.TEST, topicId);
}

const counting = (state) => state?.phase === 'work' || state?.phase === 'break';
function mondayOf(now) {
  const d = new Date(now);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
const clockFor = (state, now) => clockText(MODES[state.mode] && state.phase !== 'ready' ? remainingMs(state, now) : studiedMs(state, now));

function Controls() {
  const { t } = useT();
  const state = useTimer();
  if (!state) return null;
  const go = (action) => () => { sound.unlock(); action(); };
  return (
    <div className="study-controls">
      {state.phase === 'work' && <button className="btn btn-secondary" type="button" onClick={() => timer.pause()}>{t('study.pause')}</button>}
      {state.phase === 'paused' && <button className="btn btn-primary" type="button" onClick={go(() => timer.resume())}>{t('study.resume')}</button>}
      {state.phase === 'break' && <button className="btn btn-secondary" type="button" onClick={go(() => timer.nextRound())}>{t('study.skipBreak')}</button>}
      {state.phase === 'ready' && <button className="btn btn-primary" type="button" onClick={go(() => timer.nextRound())}>{t('study.nextRound')}</button>}
      <button className="btn btn-danger-quiet" type="button" onClick={stopSitting}><Icon name="stop" size={16} />{t('study.stop')}</button>
    </div>
  );
}

function StartForm() {
  const { t } = useT();
  const mastery = useSelector(selectDashboard)?.mastery ?? [];
  const subjects = subjectsOf(mastery);
  const [pick, setPick] = useState(() => { try { return JSON.parse(localStorage.getItem(PICK_KEY)) ?? {}; } catch { return {}; } });
  const subject = subjects.find((s) => s.id === pick.subjectId);
  const topic = subject?.topics.find((x) => x.id === pick.topicId);
  const mode = pick.mode in MODES ? pick.mode : 'stopwatch';
  const choose = (change) => {
    const next = { ...pick, ...change };
    setPick(next);
    try { localStorage.setItem(PICK_KEY, JSON.stringify(next)); } catch { /* asked again next time */ }
  };
  const start = (event) => {
    event.preventDefault();
    sound.unlock();   // the bell at the end of a focus round may only ring after a tap
    timer.start({ mode, subjectId: subject?.id ?? null, topicId: topic?.id ?? null, label: [subject?.name, topic?.name].filter(Boolean).join(' · ') });
  };
  return (
    <form className="study-pick" onSubmit={start}>
      {subjects.length > 0 && (
        <div className="study-selects">
          <label className="auth-field"><span>{t('study.subject')}</span>
            <select className="select" value={subject?.id ?? ''} onChange={(e) => choose({ subjectId: Number(e.target.value) || null, topicId: null })}>
              <option value="">{t('study.anySubject')}</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></label>
          {subject && (
            <label className="auth-field"><span>{t('study.topic')}</span>
              <select className="select" value={topic?.id ?? ''} onChange={(e) => choose({ topicId: Number(e.target.value) || null })}>
                <option value="">{t('study.wholeSubject')}</option>
                {subject.topics.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select></label>
          )}
        </div>
      )}
      <fieldset className="study-modes"><legend className="visually-hidden">{t('study.modes')}</legend>
        {Object.keys(MODES).map((key) => <button key={key} type="button" className={`chip-action${mode === key ? ' is-on' : ''}`} aria-pressed={mode === key} onClick={() => choose({ mode: key })}>{t(`study.${key}`)}</button>)}
      </fieldset>
      <button className="btn btn-primary btn-lg study-start" type="submit"><Icon name="play" size={18} />{t('study.start')}</button>
    </form>
  );
}

function Running({ state, now }) {
  const { t } = useT();
  return (
    <div className={`study-running is-${state.phase}`}>
      <p className="study-phase">{t(`study.phase.${state.phase}`)}{state.label ? ` · ${state.label}` : ''}</p>
      <p className="study-clock tnum" role="timer">{clockFor(state, now)}</p>
      <Controls />
      <button className="linkbtn" type="button" onClick={openFocusClock}>{t('study.full')}</button>
    </div>
  );
}

function GoalRing({ done, goal, label }) {
  const percent = Math.min(100, Math.round((done / goal) * 100));
  return (
    <div className="mring study-ring">
      <svg viewBox="0 0 120 120" className="mring-svg" role="img" aria-label={label}>
        <circle className="bg" cx="60" cy="60" r="44" fill="none" strokeWidth="9" />
        <circle className="fg" cx="60" cy="60" r="44" fill="none" strokeWidth="9" strokeLinecap="round" transform="rotate(-90 60 60)"
          style={{ stroke: percent >= 100 ? 'var(--ok-fill)' : 'var(--terracotta)', strokeDasharray: CIRCUMFERENCE.toFixed(2), strokeDashoffset: (CIRCUMFERENCE * (1 - percent / 100)).toFixed(2) }} />
        <text className="mring-num" x="60" y="70" textAnchor="middle">{`${percent}%`}</text>
      </svg>
    </div>
  );
}

/** Monday to Sunday of this week, with today's live total. */
function Week({ summary, today, now }) {
  const { t, language } = useT();
  const monday = mondayOf(now);
  const todayIso = isoDay(new Date(now));
  const saved = new Map((summary?.week.days ?? []).map((d) => [d.date, d.minutes]));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = isoDay(d);
    return { iso, minutes: iso === todayIso ? today : saved.get(iso) ?? 0 };
  });
  const goal = summary?.goal_minutes ?? 60;
  const top = Math.max(goal, ...days.map((d) => d.minutes));
  const total = days.reduce((sum, d) => sum + d.minutes, 0);
  const last = summary?.date === todayIso ? summary.week.last_week_minutes : 0;
  const diff = total - last;
  return (
    <div className="study-weekbox">
      <p className="mono">{t('study.weekTitle')}<strong>{minutesText(total, language)}</strong></p>
      <ol className="study-week">
        {days.map((d) => (
          <li key={d.iso} className={d.iso === todayIso ? 'is-today' : undefined} aria-label={t('study.barLabel', { day: dayName(d.iso, language, 'long'), time: minutesText(d.minutes, language) })}>
            <span className="study-barbox" aria-hidden="true"><i className={d.minutes >= goal ? 'met' : undefined} style={{ height: `${Math.round((d.minutes / top) * 100)}%` }} /></span>
            <small aria-hidden="true">{dayName(d.iso, language, 'narrow')}</small>
          </li>
        ))}
      </ol>
      {last > 0 && <p className="hint">{diff === 0 ? t('study.same') : t(diff > 0 ? 'study.more' : 'study.less', { time: minutesText(Math.abs(diff), language) })}</p>}
    </div>
  );
}

function AddTime({ close }) {
  const { t } = useT();
  const subjects = subjectsOf(useSelector(selectDashboard)?.mastery ?? []);
  const [day, setDay] = useState(isoDay());
  const [minutes, setMinutes] = useState(30);
  const [subjectId, setSubjectId] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      summaryStore.set(await backend.addStudyTime({ day, minutes: Number(minutes), ...(subjectId ? { subject_id: Number(subjectId) } : {}) }));
      notifier.success(t('study.added'));
      document.dispatchEvent(new CustomEvent('eklavya:study-changed'));
      close();
    } catch (err) { notifier.error(err); } finally { setBusy(false); }
  };
  const earliest = new Date(Date.now() - 59 * 86_400_000);
  return (
    <form className="study-add" onSubmit={save}>
      <label className="auth-field"><span>{t('study.day')}</span><input className="field" type="date" required min={isoDay(earliest)} max={isoDay()} value={day} onChange={(e) => setDay(e.target.value)} /></label>
      <label className="auth-field"><span>{t('study.minutesLabel')}</span><input className="field" type="number" required min="1" max="720" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
      {subjects.length > 0 && (
        <label className="auth-field"><span>{t('study.subject')}</span>
          <select className="select" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">{t('study.anySubject')}</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>
      )}
      <div className="study-add-actions">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{t('study.save')}</button>
        <button className="btn btn-quiet btn-sm" type="button" onClick={close}>{t('study.cancel')}</button>
      </div>
    </form>
  );
}

/** The card on Today. */
export function StudyCard() {
  const { t, language } = useT();
  const state = useTimer();
  const summary = useSummary();
  const now = useNow(counting(state));
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    summaryStore.refresh();
    const again = () => summaryStore.refresh();
    document.addEventListener('eklavya:progress', again);   // a voice call or a test just added time
    return () => document.removeEventListener('eklavya:progress', again);
  }, []);
  const today = Math.floor(todayMs({ summary, state, queue: timer.queued(), owner: studyOwner() }, now) / 60_000);
  const goal = summary?.goal_minutes ?? 60;
  const subjects = summary && summary.date >= isoDay(mondayOf(now)) ? summary.week.subjects : [];   // not last week's
  const monday = new Date(now).getDay() === 1;
  return (
    <section className="card study-card" id="studyCard" aria-labelledby="study-title">
      <div className="study-top">
        <div>
          <span className="mono">{t('study.title')}</span>
          <h2 id="study-title" className="study-today tnum">{minutesText(today, language)}<small>{t('study.goal', { time: minutesText(goal, language) })}</small></h2>
        </div>
        <GoalRing done={today} goal={goal} label={`${minutesText(today, language)}, ${t('study.goal', { time: minutesText(goal, language) })}`} />
      </div>
      {state ? <Running state={state} now={now} /> : <StartForm />}
      <Week summary={summary} today={today} now={now} />
      {subjects.length > 0 && (
        <div className="study-subjects">
          <p className="mono">{t('study.bySubject')}</p>
          <ul>{subjects.slice(0, 4).map((s) => <li key={s.subject_id ?? 'none'}><span>{s.name || t('study.other')}</span><strong>{minutesText(s.minutes, language)}</strong></li>)}</ul>
        </div>
      )}
      <div className="study-foot">
        {!adding && <button className="linkbtn" type="button" onClick={() => setAdding(true)}>{t('study.addTime')}</button>}
        <label className="study-target"><span>{t('study.target')}</span>
          <select className="select" value={goal} onChange={async (e) => { try { summaryStore.set(await backend.setStudyGoal(Number(e.target.value))); } catch (err) { notifier.error(err); } }}>
            {[...new Set([...GOALS, goal])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{minutesText(m, language)}</option>)}
          </select></label>
      </div>
      {adding && <AddTime close={() => setAdding(false)} />}
      {monday && summary?.last_week_total > 0 && (
        <button className="btn btn-secondary study-report" type="button" onClick={() => { showView('progress'); setTimeout(() => document.getElementById('week-report')?.scrollIntoView({ behavior: 'smooth' }), 600); }}>{t('study.reportReady')}</button>
      )}
    </section>
  );
}

/** The running clock in the top bar, on every page. */
export function TimerPill() {
  const { t } = useT();
  const state = useTimer();
  const now = useNow(counting(state));
  if (!state) return null;
  const time = clockFor(state, now);
  return <button className={`timer-pill is-${state.phase}`} type="button" aria-label={t('study.pill', { time })} onClick={openFocusClock}><i aria-hidden="true" /><span className="tnum">{time}</span></button>;
}

/** A modal dialog that follows `open`. */
function Modal({ open, onClose, className, labelledBy, children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (open && !ref.current.open) ref.current.showModal();
    if (!open && ref.current.open) ref.current.close();
  }, [open]);
  return <dialog ref={ref} className={className} aria-labelledby={labelledBy} onClose={() => open && onClose()}>{open && children}</dialog>;
}

function StillThere({ open, close }) {
  const { t } = useT();
  const state = useTimer();
  const [minutes, setMinutes] = useState(60);
  const began = state?.startedAt ? new Date(state.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  return (
    <Modal open={open && Boolean(state)} onClose={close} className="auth" labelledBy="still-title">
      <div className="auth-card">
        <h2 id="still-title">{t('study.still')}</h2>
        <p className="hint">{t('study.stillText', { time: began })}</p>
        <button className="btn btn-primary btn-lg" type="button" onClick={() => { timer.stillHere(); close(); }}>{t('study.keep')}</button>
        <form className="auth-form" onSubmit={(e) => { e.preventDefault(); finishSitting(timer.realTime(Number(minutes))); close(); }}>
          <label className="auth-field"><span>{t('study.real')}</span><input className="field" type="number" min="0" max="720" required value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
          <button className="btn btn-secondary" type="submit">{t('study.saveReal')}</button>
        </form>
        <button className="link-btn" type="button" onClick={() => { timer.throwAway(); close(); }}>{t('study.throw')}</button>
      </div>
    </Modal>
  );
}

function FocusClock({ open, close, noise, setNoise }) {
  const { t } = useT();
  const state = useTimer();
  const now = useNow(open && counting(state));
  const shown = open && Boolean(state);
  useEffect(() => {   // keep the screen on while the big clock shows
    if (!shown) return undefined;
    let lock = null;
    let gone = false;
    const hold = async () => {
      try { lock = await navigator.wakeLock?.request('screen'); if (gone) lock?.release().catch(() => {}); } catch { /* the screen may sleep */ }
    };
    hold();
    const back = () => { if (document.visibilityState === 'visible') hold(); };
    document.addEventListener('visibilitychange', back);
    return () => { gone = true; document.removeEventListener('visibilitychange', back); lock?.release().catch(() => {}); };
  }, [shown]);
  return (
    <Modal open={shown} onClose={close} className="focus-clock" labelledBy="focus-phase">
      {state && (
        <div className="focus-inner">
          <p className="mono" id="focus-phase">{t(`study.phase.${state.phase}`)}</p>
          <p className="focus-time tnum" role="timer">{clockFor(state, now)}</p>
          {state.label && <p className="focus-label">{state.label}</p>}
          <Controls />
          <div className="study-noise" role="group" aria-label={t('study.sound')}>
            <span className="mono">{t('study.sound')}</span>
            {[[null, 'study.soundOff'], ['rain', 'study.rain'], ['soft', 'study.soft']].map(([kind, key]) => (
              <button key={key} type="button" className={`chip-action${noise === kind ? ' is-on' : ''}`} aria-pressed={noise === kind} onClick={() => { sound.unlock(); setNoise(kind); }}>{t(key)}</button>
            ))}
          </div>
          <button className="linkbtn" type="button" onClick={close}>{t('study.small')}</button>
        </div>
      )}
    </Modal>
  );
}

function AfterSitting({ done, close }) {
  const { t, language } = useT();
  return (
    <Modal open={Boolean(done)} onClose={close} className="auth" labelledBy="done-title">
      {done && (
        <div className="auth-card">
          <h2 id="done-title">{t('study.done', { time: minutesText(done.minutes, language) })}</h2>
          <p>{t('study.quickAsk', { topic: done.topic.name })}</p>
          <button className="btn btn-primary btn-lg" type="button" onClick={() => { close(); quickTest(done.topic.id); }}>{t('study.quick')}</button>
          <button className="link-btn" type="button" onClick={close}>{t('study.notNow')}</button>
        </div>
      )}
    </Modal>
  );
}

/** Always mounted: moves the clock on, rings, sends finished time, and owns the timer's dialogs. */
export function StudyHost() {
  const { t, language } = useT();
  const state = useTimer();
  const mastery = useSelector(selectDashboard)?.mastery ?? [];
  const masteryNow = useRef(mastery);
  masteryNow.current = mastery;
  const [focus, setFocus] = useState(false);
  const [still, setStill] = useState(false);
  const [done, setDone] = useState(null);
  const [noise, setNoise] = useState(null);
  const active = counting(state);

  useEffect(() => {   // each second while counting: focus mode moves on and rings; a long stopwatch asks if you are still there
    const step = () => {
      if (timer.tick()) sound.bell();
      if (timer.overdue()) setStill(true);
    };
    step();
    if (!active) return undefined;
    const id = setInterval(step, 1000);
    const back = () => { if (document.visibilityState === 'visible') step(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', back); };
  }, [active]);

  useEffect(() => {
    const unsubscribe = timer.subscribe(syncStudy);
    const online = () => syncStudy();
    const otherTab = (e) => { if (e.key === STATE_KEY) timer.reload(); };
    const retry = setInterval(syncStudy, 60_000);
    syncStudy();
    addEventListener('online', online);
    addEventListener('storage', otherTab);
    return () => { unsubscribe(); clearInterval(retry); removeEventListener('online', online); removeEventListener('storage', otherTab); };
  }, []);

  useEffect(() => {
    const openClock = () => setFocus(true);
    const askStill = () => setStill(true);
    const studied = (event) => {
      const { sitting, studiedMs: ms } = event.detail ?? {};
      const minutes = Math.round((ms ?? 0) / 60_000);
      if (!minutes) return;
      const topic = ms >= ASK_AFTER_MS ? topicToAsk(sitting, masteryNow.current) : null;
      if (topic) setDone({ minutes, topic }); else notifier.success(t('study.done', { time: minutesText(minutes, language) }));
    };
    document.addEventListener('eklavya:focus-clock', openClock);
    document.addEventListener('eklavya:still-there', askStill);
    document.addEventListener('eklavya:studied', studied);
    return () => {
      document.removeEventListener('eklavya:focus-clock', openClock);
      document.removeEventListener('eklavya:still-there', askStill);
      document.removeEventListener('eklavya:studied', studied);
    };
  }, [t, language]);

  useEffect(() => { sound.ambient(noise && state?.phase === 'work' ? noise : null); }, [noise, state?.phase]);
  useEffect(() => { if (!state) { setFocus(false); setStill(false); } }, [state]);

  return (
    <>
      <FocusClock open={focus} close={() => setFocus(false)} noise={noise} setNoise={setNoise} />
      <StillThere open={still} close={() => setStill(false)} />
      <AfterSitting done={done} close={() => setDone(null)} />
    </>
  );
}
