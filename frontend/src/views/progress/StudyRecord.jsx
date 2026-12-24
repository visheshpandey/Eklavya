// The study record on Progress: the week in numbers (hours next to what improved) and the diary, a month of study by day.
import { useCallback, useEffect, useState } from 'react';
import { backend, notifier, session, showView } from '../../core.js';
import { useSelector, useT } from '../../hooks.js';
import { summaryStore } from '../../study.js';
import { selectDashboard } from '../../../js/state/selectors.js';
import { dayName, isoDay, minutesText } from '../../../js/lib/study-format.js';
import { signed } from '../../../js/lib/format.js';
import { shareWeek } from '../../../js/lib/share-card.js';
import { SESSION_MODE } from '../../../js/lib/protocol.js';
import { quickTest, topicToAsk } from '../../ui/StudyTimer.jsx';
import { Icon } from '../../ui/Icon.jsx';

const MANY_MINUTES = 120;   // this much time with little change: test yourself instead of reading again
const LITTLE_CHANGE = 2;
const mondayIso = () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDay(d); };
const changed = () => { document.dispatchEvent(new CustomEvent('eklavya:study-changed')); summaryStore.refresh(); };

/** Calls `load` now, again when `key` changes, and whenever the study record changes. */
function useStudyData(load, key) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const run = useCallback(async () => {
    try { setData(await load()); setFailed(''); } catch (err) { setFailed(err.message); }
  }, [key]);
  useEffect(() => {
    setData(null);
    run();
    document.addEventListener('eklavya:study-changed', run);
    return () => document.removeEventListener('eklavya:study-changed', run);
  }, [run]);
  return [data, failed];
}

export function WeekReport() {
  const { t, language } = useT();
  const [which, setWhich] = useState('last');
  const [report, failed] = useStudyData(() => backend.studyWeek(which === 'this' ? mondayIso() : ''), which);
  const mastery = useSelector(selectDashboard)?.mastery ?? [];
  const stuck = (report?.subjects ?? []).find((s) => s.subject_id && s.minutes >= MANY_MINUTES && (s.change === null || s.change <= LITTLE_CHANGE));
  const stuckTopic = stuck ? topicToAsk({ subjectId: stuck.subject_id }, mastery) : null;
  const diff = report ? report.minutes - report.previous_minutes : 0;
  const share = async () => {
    try { if (await shareWeek(report, { t, language }) === 'saved') notifier.success(t('week.saved')); } catch (err) { notifier.error(err); }
  };
  const talk = () => { showView('study'); session.start(SESSION_MODE.FREE, null, { about: 'week' }); };
  return (
    <section className="card week-report" id="week-report" aria-labelledby="week-title">
      <div className="week-head">
        <h3 id="week-title">{t('week.title')}</h3>
        <div className="week-pick" role="group" aria-labelledby="week-title">
          {['last', 'this'].map((key) => <button key={key} type="button" className={`chip-action${which === key ? ' is-on' : ''}`} aria-pressed={which === key} onClick={() => setWhich(key)}>{t(`week.${key}`)}</button>)}
        </div>
      </div>
      {failed && <p className="hint" role="alert">{failed}</p>}
      {report && !report.minutes && <p className="hint">{t('week.none')}</p>}
      {report?.minutes > 0 && (
        <>
          <p className="week-total">{t('week.total', { time: minutesText(report.minutes, language) })}</p>
          {report.previous_minutes > 0 && diff !== 0 && <p className="hint">{t(diff > 0 ? 'week.moreThan' : 'week.lessThan', { time: minutesText(Math.abs(diff), language) })}</p>}
          {report.best_day && <p className="hint">{t('week.best', { day: dayName(report.best_day.date, language, 'long'), time: minutesText(report.best_day.minutes, language) })}</p>}
          {report.subjects.length > 0 && (
            <>
              <p className="mono">{t('week.subjects')}</p>
              <ul className="week-subjects">
                {report.subjects.map((s) => (
                  <li key={s.subject_id ?? 'none'}>
                    <span>{s.name || t('study.other')}</span>
                    <strong>{minutesText(s.minutes, language)}</strong>
                    <span className={s.change > 0 ? 'up' : undefined}>{s.change === null ? t('week.notTested') : t('week.points', { change: signed(s.change) })}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {stuckTopic && (
            <p className="week-tip">{t('week.testInstead', { subject: stuck.name })}
              <button className="btn btn-secondary btn-sm" type="button" onClick={() => quickTest(stuckTopic.id)}>{t('study.quick')}</button></p>
          )}
          {report.improved.length > 0 && <p><strong>{`${t('week.improved')}: `}</strong>{report.improved.map((x) => `${x.topic} ${x.before}% → ${x.after}%`).join(' · ')}</p>}
          <p className="hint">{[
            report.cleared_count ? t('week.cleared', { n: report.cleared_count }) : null,
            report.answers ? t('week.answers', { n: report.answers, ok: report.correct }) : null,
            report.written ? t('week.written', { n: report.written }) : null,
            report.mocks.length ? t('week.mocks', { scores: report.mocks.map((m) => `${m.correct}/${m.total}`).join(', ') }) : null,
          ].filter(Boolean).join(' · ')}</p>
          <div className="week-acts">
            <button className="btn btn-primary" type="button" onClick={talk}><Icon name="microphone" size={16} />{t('week.talk')}</button>
            <button className="btn btn-secondary" type="button" onClick={share}>{t('week.share')}</button>
          </div>
        </>
      )}
    </section>
  );
}

const monthOf = (month, step) => { const d = new Date(`${month}-15T12:00:00`); d.setMonth(d.getMonth() + step); return isoDay(d).slice(0, 7); };
/** 0 (nothing) to 4 (the daily target reached). */
export const level = (minutes, goal) => (!minutes ? 0 : minutes >= goal ? 4 : Math.min(3, Math.floor((minutes / goal) * 3) + 1));

function Entry({ entry, reload }) {
  const { t, language } = useT();
  const [editing, setEditing] = useState(false);
  const [minutes, setMinutes] = useState(entry.minutes);
  const act = async (task) => { try { await task(); changed(); reload(); } catch (err) { notifier.error(err); } };
  return (
    <li className="diary-entry">
      <span className="diary-what">
        <strong>{entry.kind === 'manual' ? t('diary.kind.manual') : `${entry.start} · ${t(`diary.kind.${entry.kind}`)}`}</strong>
        <span className="hint">{[entry.subject, entry.topic].filter(Boolean).join(' · ')}</span>
      </span>
      {editing ? (
        <form className="diary-edit" onSubmit={(e) => { e.preventDefault(); act(async () => { await backend.changeStudyEntry(entry.id, Number(minutes)); setEditing(false); }); }}>
          <label className="visually-hidden" htmlFor={`entry-${entry.id}`}>{t('study.minutesLabel')}</label>
          <input id={`entry-${entry.id}`} className="field" type="number" min="1" max="720" required value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          <button className="btn btn-primary btn-sm" type="submit">{t('study.save')}</button>
        </form>
      ) : <span className="tnum">{minutesText(entry.minutes, language)}</span>}
      <span className="diary-acts">
        {entry.can_change && !editing && <button className="btn btn-quiet btn-sm" type="button" onClick={() => setEditing(true)}>{t('diary.change')}</button>}
        <button className="btn btn-danger-quiet btn-sm" type="button" onClick={() => { if (confirm(t('diary.deleteAsk'))) act(() => backend.deleteStudyEntry(entry.id)); }}>{t('diary.delete')}</button>
      </span>
    </li>
  );
}

function Day({ day }) {
  const { t, language } = useT();
  const [data, failed] = useStudyData(() => backend.studyDay(day), day);
  if (failed) return <p className="hint" role="alert">{failed}</p>;
  if (!data) return null;
  return (
    <div className="diary-day">
      <h4>{`${new Intl.DateTimeFormat(language === 'hindi' ? 'hi-IN' : 'en-GB', { day: 'numeric', month: 'long' }).format(new Date(`${day}T12:00:00`))} · ${minutesText(data.minutes, language)}`}</h4>
      {data.entries.length ? <ul className="list">{data.entries.map((e) => <Entry key={`${e.id}-${e.minutes}`} entry={e} reload={changed} />)}</ul>
        : <p className="hint">{t('diary.empty')}</p>}
    </div>
  );
}

export function StudyDiary() {
  const { t, language } = useT();
  const [month, setMonth] = useState(() => isoDay().slice(0, 7));
  const [day, setDay] = useState(null);
  const [data, failed] = useStudyData(() => backend.studyMonth(month), month);
  const first = new Date(`${month}-01T12:00:00`);
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const blanks = (first.getDay() + 6) % 7;
  const goal = data?.goal_minutes ?? 60;
  const label = new Intl.DateTimeFormat(language === 'hindi' ? 'hi-IN' : 'en-GB', { month: 'long', year: 'numeric' }).format(first);
  return (
    <section className="card diary" aria-labelledby="diary-title">
      <div className="week-head">
        <h3 id="diary-title">{t('diary.title')}</h3>
        <div className="diary-nav">
          <button className="icon-btn" type="button" aria-label={t('diary.prev')} onClick={() => { setDay(null); setMonth(monthOf(month, -1)); }}><Icon name="arrow-left" size={16} /></button>
          <span className="mono">{label}</span>
          <button className="icon-btn" type="button" aria-label={t('diary.next')} disabled={month >= isoDay().slice(0, 7)} onClick={() => { setDay(null); setMonth(monthOf(month, 1)); }}><Icon name="arrow-right" size={16} /></button>
        </div>
      </div>
      {failed && <p className="hint" role="alert">{failed}</p>}
      <div className="diary-grid">
        {Array.from({ length: 7 }, (_, i) => <span key={i} className="diary-head" aria-hidden="true">{dayName(isoDay(new Date(2026, 0, 5 + i)), language, 'narrow')}</span>)}
        {Array.from({ length: blanks }, (_, i) => <span key={`blank-${i}`} aria-hidden="true" />)}
        {Array.from({ length: count }, (_, i) => {
          const iso = `${month}-${String(i + 1).padStart(2, '0')}`;
          const minutes = data?.days[iso] ?? 0;
          return (
            <button key={iso} type="button" className={`diary-cell l${level(minutes, goal)}${day === iso ? ' is-on' : ''}`} disabled={iso > isoDay()}
              aria-pressed={day === iso} aria-label={t('diary.cell', { day: i + 1, time: minutesText(minutes, language) })} onClick={() => setDay(iso)}>{i + 1}</button>
          );
        })}
      </div>
      {day ? <Day key={day} day={day} /> : <p className="hint">{t('diary.pick')}</p>}
    </section>
  );
}
