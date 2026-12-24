// Today: greeting and goal, the desk with your next session, today's route (three steps), your subjects, and under "More for today"
// the plan, the topics due and the exam planner.
import { useEffect, useState } from 'react';
import { bus, home, markRoute, notes, routeDay, session, showView, startMode } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectDashboard, selectPlan, selectToday } from '../../js/state/selectors.js';
import { dateLine, firstName, greetingKey } from '../../js/lib/greeting.js';
import { buildRoute, loadRouteDone, routeProgress } from '../../js/lib/route.js';
import { groupBySubject, groupSubjects } from '../../js/lib/subjects.js';
import { shortDate } from '../../js/lib/format.js';
import { SESSION_MODE } from '../../js/lib/protocol.js';
import { getUser } from '../../js/lib/session.js';
import { agentLine, replanNote } from '../../js/lib/planner.js';
import { Icon } from '../ui/Icon.jsx';
import { openCram } from '../ui/CramDialog.jsx';
import { StudyCard } from '../ui/StudyTimer.jsx';
import { useHeroBook } from '../motion.js';

const QUOTES = [
  "You don't have to know it all. Just understand the next thing.",
  'Small steps, taken every day, get you further than one long night.',
  'Being confused is the start of understanding, not the opposite of it.',
  'Explain it to yourself out loud. If it feels clear, it is.',
  'A little progress adds up.',
];
const MODE_FOR_KIND = { revise: SESSION_MODE.REVISE, learn: SESSION_MODE.LEARN, test: SESSION_MODE.TEST };
const MAX_COUNTDOWN_DAYS = 1100;
const MINUTE_CHOICES = [15, 30, 45, 60, 90];
const PREVIEW_DAYS = 7;
const openNotes = () => showView('library');
const study = (mode, topicId) => { showView('study'); startMode(mode, topicId); };
const run = (action) => (action?.type === 'cards' ? showView('flashcards') : action ? study(action.mode, action.topicId) : openNotes());

function Head({ today }) {
  const { t, language } = useT();
  const name = firstName(getUser()?.name ?? '');
  const greeting = t(greetingKey(new Date()));
  const stop = t('punct.stop');
  const goal = today?.goal;
  return (
    <div id="todayHead">
      <p className="mono">{dateLine(new Date(), language === 'hindi' ? 'hi-IN' : 'en-US', t('home.dateTail'))}</p>
      <h1 className="page-title">{name ? <><span>{`${greeting},`}</span>{' '}<em>{`${name}${stop}`}</em></> : <><span>{greeting}</span><em>{stop}</em></>}</h1>
      <p className="lead">{t('home.lead')}</p>
      {goal && (
        <div className="goal" role="group" aria-label={t('home.goalLabel', { done: Math.min(goal.done, goal.target), target: goal.target })}>
          <span className="mono">{goal.reached ? t('home.goalReached') : t('home.goal', { done: goal.done, target: goal.target })}</span>
          <span className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round((goal.done / goal.target) * 100))}%` }} /></span>
          <small>{goal.reached ? t('home.goalSafe') : t('home.goalLeft', { n: goal.left })}</small>
        </div>
      )}
    </div>
  );
}

/** The desk and book lean toward the pointer (skipped for reduced motion). */
function lean(event) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const desk = event.currentTarget;
  const book = desk.querySelector('.book');
  const box = desk.getBoundingClientRect();
  const x = event.type === 'pointerleave' ? 0 : (event.clientX - box.left) / box.width - 0.5;
  const y = event.type === 'pointerleave' ? 0 : (event.clientY - box.top) / box.height - 0.5;
  desk.style.setProperty('--px', x.toFixed(3));
  desk.style.setProperty('--py', y.toFixed(3));
  book.style.setProperty('--tx', `${(-y * 22).toFixed(1)}deg`);
  book.style.setProperty('--ty', `${(x * 26).toFixed(1)}deg`);
}

function Hero({ today, dashboard, steps }) {
  const { t } = useT();
  const next = steps[1].action ?? steps[0].action;
  const row = next ? (dashboard?.mastery ?? []).find((m) => m.topic_id === next.topicId) : null;
  const topic = row?.topic_name ?? steps[1].topic ?? steps[0].topic ?? '';
  const open = (dashboard?.alerts ?? []).filter((a) => a.type === 'misconception').length;
  const streak = today?.streak ?? 0;
  const [loading, setLoading] = useState(false);
  const deskRef = useHeroBook({ topic: next ? topic : '', mastery: row?.mastery_score ?? 0, open, streak, steps: steps.map((s) => s.title) });
  const loadDemo = async () => { setLoading(true); await notes.loadDemo(); await home.refresh(); setLoading(false); };
  return (
    <div id="todayHero">
      <div className="hero">
        <div>
          <span className="mono">{t('home.nextSession')}</span>
          <h2>{next ? topic : t('home.notesComma')}<br /><em>{next ? t('home.oneStep') : t('home.outLoud')}</em></h2>
          <p>{next ? t('home.continue', { topic }) : t('home.addIntro')}</p>
          <div className="hero-acts">
            <button className="btn btn-primary" type="button" onClick={() => (next ? study(next.mode ?? 'learn', next.topicId) : openNotes())}>{next ? t('home.startLearning') : t('home.addNotes')}</button>
            {!next && <button className="btn btn-secondary" type="button" id="heroDemo" disabled={loading} onClick={loadDemo}>{loading ? t('notes.loading') : t('home.tryDemo')}</button>}
          </div>
          <ul className="hero-chips" aria-label={t('home.chipsLabel')}>{['home.chip1', 'home.chip2', 'home.chip3'].map((key) => <li key={key}>{t(key)}</li>)}</ul>
        </div>
        <div ref={deskRef} className="desk" id="desk" aria-hidden="true" onPointerMove={lean} onPointerLeave={lean}>
          <div className="float">
            <div className="book">
              <div className="cover" />
              <div className="page l"><span className="mono">{next ? t('home.nextTopic') : t('home.yourNotes')}</span><div className="t">{next ? topic : t('home.addYourNotes')}</div><i /><i /><i className="s" /><div className="heq">{row ? t('home.masteryPct', { n: Math.round(row.mastery_score) }) : t('home.ready')}</div><i /></div>
              <div className="page r"><span className="mono">{t('home.whereYouAre')}</span><div className="hill hb" /><div className="hill hf" /><p className="cap">{t('home.pickUp')}</p><i /><i /></div>
              <div className="spine" />
            </div>
          </div>
          <div className="sticky n1"><small className="mono">{t('home.openMistakes')}</small><strong>{open}</strong></div>
          <div className="sticky n2"><small className="mono">{t('home.keepGoing')}</small><strong>{t('home.dayStreak', { n: streak })}</strong></div>
        </div>
      </div>
    </div>
  );
}

function Route({ steps }) {
  const { t, language } = useT();
  const [done, setDone] = useState(() => loadRouteDone(localStorage, routeDay()));
  useEffect(() => {
    const reload = () => setDone(loadRouteDone(localStorage, routeDay()));
    reload();
    document.addEventListener('eklavya:route', reload);
    return () => document.removeEventListener('eklavya:route', reload);
  }, []);
  const progress = routeProgress(done, language);
  return (
    <section className="card" id="route" aria-label="Today's route">
      <span className="mono">{progress.label}</span>
      <span className="bar"><i style={{ width: `${progress.percent}%` }} /></span>
      {steps.map((step, index) => {
        const finished = Boolean(done[step.key]);
        return (
          <button key={step.key} className={`rstep${finished ? ' done' : ''}${!finished && progress.current === step.key ? ' cur' : ''}`} type="button" data-step={step.key} onClick={() => run(step.action)}>
            <span className="mk">{finished ? '✓' : String(index + 1).padStart(2, '0')}</span>
            <span><b>{step.title}</b><small>{step.sub}</small></span>
            <time>{t('home.minutes', { n: step.minutes })}</time>
          </button>
        );
      })}
    </section>
  );
}

function Subjects({ dashboard }) {
  const { t } = useT();
  const list = groupSubjects(dashboard?.mastery ?? []).slice(0, 6);
  if (!list.length) {
    return (
      <div className="subs" id="subjects">
        <div className="sub s-g"><span className="mono">{t('home.nothingYet')}</span><span className="serif-sm">{t('home.firstNotes')}</span><span className="det">{t('home.subjectsAppear')}</span>
          <button className="btn btn-primary" type="button" onClick={openNotes}>{t('home.addNotes')}</button></div>
      </div>
    );
  }
  return (
    <div className="subs" id="subjects">
      {list.map((subject) => (
        <button key={subject.id} className={`sub s-${subject.tone}`} type="button" onClick={() => { bus.mapTopic = subject.weakestTopicId; notes.openTopic(subject.weakestTopicId); showView('progress'); }}>
          <span className="mono">{t(`tone.${subject.tone}`)}</span><span className="serif-sm">{subject.name}</span>
          <span className="det">{`${t('home.topics', { n: subject.topics })} · ${subject.weak ? t('home.toRevisit', { n: subject.weak }) : t('home.steady')}`}</span>
          <span className="bar"><i style={{ width: `${subject.mastery ?? 0}%` }} /></span>
          <span className="row mono"><span>{t('home.mastery')}</span><strong>{subject.mastery === null ? t('home.notStarted') : `${subject.mastery}%`}</strong></span>
        </button>
      ))}
    </div>
  );
}

function Plan({ today }) {
  const { t } = useT();
  if (!today) return <div id="todayMore" className="today"><div className="skeleton sk-today" role="status" aria-label="Loading your day" /></div>;
  const days = today.exam_days_left;
  const chips = (
    <div className="today-head"><div className="today-chips">
      <span className={`chip-static${today.streak ? ' is-on' : ''}`}><Icon name="fire" size={18} />{today.streak ? t('today.streak', { n: today.streak }) : t('today.streakNone')}</span>
      {days != null && days >= 0 && days <= MAX_COUNTDOWN_DAYS && <span className="chip-static"><Icon name="calendar-blank" size={18} />{days === 0 ? t('today.examToday') : t('today.exam', { n: days })}</span>}
      {today.cards_due > 0 && <button className="chip-static chip-action" type="button" onClick={() => showView('flashcards')}><Icon name="cards" size={18} />{`${today.cards_due} card${today.cards_due > 1 ? 's' : ''} to review`}</button>}
    </div></div>
  );
  if (!today.has_notes) {
    return <div id="todayMore" className="today">{chips}<div className="empty-state"><p>{t('today.noNotes')}</p><button className="btn btn-primary" type="button" onClick={openNotes}><Icon name="upload-simple" size={18} />{t('today.addNotes')}</button></div></div>;
  }
  const first = today.plan[0];
  const last = today.last_session;
  return (
    <div id="todayMore" className="today">
      {chips}
      {today.cram && <section className="block cram-card" aria-labelledby="cram-card-title"><h3 id="cram-card-title">{t('cram.title')}</h3><p>{t('cram.card')}</p>
        <button className="btn btn-primary" type="button" onClick={openCram}>{t('cram.open')}</button></section>}
      <section className="today-plan" aria-labelledby="today-plan-title">
        <div className="today-plan-head"><h3 id="today-plan-title">{t('today.plan')}</h3>{today.plan_minutes > 0 && <span className="hint">{t('today.planMinutes', { n: today.plan_minutes })}</span>}</div>
        {today.plan.length ? (
          <ol className="plan-list">
            {today.plan.map((item) => (
              <li className="plan-item" key={`${item.kind}-${item.topic_id}`}>
                <span className={`plan-kind kind-${item.kind}`}>{t(`kind.${item.kind}`)}</span>
                <div className="plan-text"><button className="link-btn plan-topic" type="button" onClick={() => notes.openTopic(item.topic_id)}>{item.topic}</button><span className="plan-reason">{item.reason}</span></div>
                <span className="plan-min">{`${item.minutes} min`}</span>
                <button className="btn btn-secondary btn-sm" type="button" aria-label={`${t('today.start')}: ${item.topic}`} onClick={() => study(MODE_FOR_KIND[item.kind] ?? SESSION_MODE.LEARN, item.topic_id)}><Icon name="play" size={16} />{t('today.start')}</button>
              </li>
            ))}
          </ol>
        ) : <p className="hint">{t('today.nothing')}</p>}
        {first && <button className="btn btn-primary btn-lg today-start" type="button" onClick={() => study(MODE_FOR_KIND[first.kind] ?? SESSION_MODE.LEARN, first.topic_id)}><Icon name="microphone" size={20} />{t('today.startPlan')}</button>}
      </section>
      {today.due.length > today.plan.filter((p) => p.kind === 'revise').length && (
        <section className="block" aria-labelledby="today-due-title">
          <h3 id="today-due-title">{t('today.due')}</h3>
          <ul className="list">
            {today.due.map((d) => (
              <li className="due-row" key={d.topic_id}>
                <button className="link-btn" type="button" onClick={() => notes.openTopic(d.topic_id)}>{d.topic}</button>
                <span className="hint">{d.overdue_days ? t('today.overdue', { n: d.overdue_days }) : t('today.dueToday')}</span>
                <button className="btn btn-quiet btn-sm" type="button" onClick={() => study(SESSION_MODE.REVISE, d.topic_id)}>{t('kind.revise')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {last && <p className="today-last"><strong>{`${t('today.last')}: `}</strong>{[last.mode_name, last.topic, t('today.turns', { n: last.turns }), shortDate(last.date)].filter(Boolean).join(' · ')}</p>}
    </div>
  );
}

const isoDay = (date) => date.toISOString().slice(0, 10);
const dayLabel = (iso, language) => `${new Intl.DateTimeFormat(language === 'hindi' ? 'hi-IN' : 'en-GB', { weekday: 'short' }).format(new Date(`${iso}T12:00:00`))}, ${shortDate(iso)}`;

function Planner() {
  const { t, language } = useT();
  const plan = useSelector(selectPlan);
  const [draft, setDraft] = useState(null);   // typed but not saved: kept across refreshes
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const date = draft?.date ?? plan?.exam_date ?? '';
  const minutes = draft?.minutes ?? plan?.minutes_per_day ?? 30;
  const days = plan?.plan?.days ?? [];
  const leftOut = plan?.plan?.left_out ?? [];   // topics that do not fit the days and minutes: said out loud, not dropped silently
  const note = replanNote(plan);
  const save = async (event) => {
    event.preventDefault();
    if (!date) { event.currentTarget.querySelector('#exam-date').focus(); return; }
    setBusy(true);
    await home.savePlan(date, Number(minutes));
    setDraft(null); setBusy(false);
  };
  return (
    <section id="planner" className="block planner" aria-label="Exam planner">
      <h3 className="block-title"><Icon name="calendar-blank" size={20} />{t('planner.title')}</h3>
      <form className="planner-form" onSubmit={save}>
        <label className="field-label" htmlFor="exam-date">{t('planner.date')}</label>
        <input className="field" type="date" id="exam-date" min={isoDay(new Date(Date.now() + 86_400_000))} max={isoDay(new Date(Date.now() + MAX_COUNTDOWN_DAYS * 86_400_000))} value={date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
        <label className="field-label" htmlFor="exam-minutes">{t('planner.minutes')}</label>
        <select className="select" id="exam-minutes" value={minutes} onChange={(e) => setDraft({ ...draft, minutes: Number(e.target.value) })}>{MINUTE_CHOICES.map((m) => <option key={m} value={m}>{`${m} min`}</option>)}</select>
        <div className="planner-actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Planning…' : <><Icon name="calendar-blank" size={18} />{t('planner.save')}</>}</button>
          {plan?.exam_date && <button className="btn btn-quiet" type="button" onClick={() => { setDraft(null); home.clearPlan(); }}>{t('planner.clear')}</button>}
        </div>
      </form>
      {note && <p className="replan-note" role="status"><span className="mono">Plan updated</span>{note}</p>}
      {leftOut.length > 0 && (
        <p className="hint left-out" role="status">
          {t('planner.leftOut', { covered: plan.plan.topics_covered, total: plan.plan.topics_total })}
          {` ${leftOut.slice(0, 6).map((topic) => topic.topic).join(', ')}${leftOut.length > 6 ? ` ${t('planner.more', { n: leftOut.length - 6 })}` : ''}`}
        </p>
      )}
      {days.length > 0 ? (
        <>
          <p className="hint planner-agent">{agentLine(language)}</p>
          <h4 className="sub-title">{showAll ? t('planner.title') : t('planner.next')}</h4>
          <ol className="plan-days">
            {(showAll ? days : days.slice(0, PREVIEW_DAYS)).map((day) => (
              <li className="plan-day" key={day.date}>
                <span className="plan-date">{dayLabel(day.date, language)}</span>
                {day.items.length ? (
                  <span className="plan-day-items">
                    {groupBySubject(day.items).map((group, i) => (
                      <span className="plan-group" key={group.subject ?? i}>
                        {group.subject && <span className="plan-subject mono">{group.subject}</span>}
                        {group.items.map((item) => <button key={`${item.kind}-${item.topic_id}`} className={`chip kind-${item.kind}`} type="button" title={`${item.topic} · ${t(`kind.${item.kind}`)} · ${item.minutes} min`} onClick={() => notes.openTopic(item.topic_id)}>{`${item.shortTopic} · ${t(`kind.${item.kind}`)}`}</button>)}
                      </span>
                    ))}
                  </span>
                ) : <span className="hint">{t('planner.rest')}</span>}
              </li>
            ))}
          </ol>
          {days.length > PREVIEW_DAYS && !showAll && <button className="btn btn-quiet btn-sm" type="button" onClick={() => setShowAll(true)}>{t('planner.all')}</button>}
        </>
      ) : <p className="hint">{t('planner.empty')}</p>}
    </section>
  );
}

export default function Today() {
  const { t, language } = useT();
  const today = useSelector(selectToday);
  const dashboard = useSelector(selectDashboard);
  const ready = Boolean(today && dashboard);
  const steps = buildRoute({ plan: today?.plan ?? [], due: today?.due ?? [], mastery: dashboard?.mastery ?? [], cardsDue: today?.cards_due ?? 0, language });
  useEffect(() => { if (today && (today.cards_total ?? 0) > 0 && today.cards_due === 0) markRoute('cards'); }, [today]);
  return (
    <section id="panel-today" className="panel" role="tabpanel" aria-labelledby="tab-today">
      <Head today={today} />
      {ready ? <Hero today={today} dashboard={dashboard} steps={steps} /> : <div id="todayHero"><div className="skeleton sk-hero" role="status" aria-label={t('home.loading')} /></div>}
      <StudyCard />
      <div className="section"><div><span className="mono">{t('pg.route')}</span><h2 className="section-title">{t('pg.oneStep')}</h2></div></div>
      <div className="two">
        {ready ? <Route steps={steps} /> : <section className="card" id="route"><span className="skeleton sk-line" />{[1, 2, 3].map((n) => <span key={n} className="skeleton sk-step" />)}</section>}
        <section className="card note-card">
          <span className="mono">{t('pg.note')}</span>
          <p className="quote" id="quote">{`“${QUOTES[Math.floor(Date.now() / 86_400_000) % QUOTES.length]}”`}</p>
          <button className="linkbtn" id="talkIt" type="button" onClick={() => { showView('study'); session.start(SESSION_MODE.FREE); }}>{t('pg.talkThrough')}</button>
        </section>
      </div>
      <div className="section"><div><span className="mono">{t('pg.subjects')}</span><h2 className="section-title">{t('pg.shape')}</h2></div><button className="linkbtn" id="seeMap" type="button" onClick={() => showView('progress')}>{t('pg.connect')}</button></div>
      {ready ? <Subjects dashboard={dashboard} /> : <div className="subs" id="subjects">{[1, 2, 3, 4, 5, 6].map((n) => <span key={n} className="skeleton sk-sub" />)}</div>}
      <details className="fold today-more">
        <summary><span className="mono">{t('pg.more')}</span><b>{t('pg.moreText')}</b></summary>
        <Plan today={today} />
        <Planner />
      </details>
    </section>
  );
}
