import { useEffect, useState } from 'react';
import { backend } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectDashboard, selectToday } from '../../js/state/selectors.js';
import { MASTERY_HELP, badgeProgressText, plainCount } from '../../js/lib/progress-text.js';
import { groupSubjects } from '../../js/lib/subjects.js';
import { Icon } from '../ui/Icon.jsx';
import { requestMockRound } from '../core.js';
import { MasteryChart, MasteryRing, MasteryRows } from './progress/charts.jsx';
import { ConceptMap } from './progress/ConceptMap.jsx';
import { Alerts, DecisionLog, History, MissionCard, Results } from './progress/lists.jsx';
import { MockExam } from './progress/MockExam.jsx';
import { StudyPack } from './progress/StudyPack.jsx';
import { StudyDiary, WeekReport } from './progress/StudyRecord.jsx';

const BADGE_ICONS = { fire: 'fire', trophy: 'trophy', cards: 'cards', microphone: 'microphone', users: 'student', chat: 'chats-circle' };

function Stat({ label, value, note, tone, help }) {
  return (
    <div className="stat" title={help}>
      <span className="mono">{label}</span>
      <strong className="tnum" style={tone ? { color: `var(--${tone})` } : undefined}>{value}</strong>
      <p>{note}</p>
    </div>
  );
}

/** The numbers at the top of Progress, from the real dashboard and Today data. */
function StatTiles() {
  const dashboard = useSelector(selectDashboard);
  const today = useSelector(selectToday);
  const { t } = useT();
  const mastery = dashboard?.mastery ?? [];
  const attempts = dashboard?.progress ?? [];
  const right = attempts.filter((a) => a.is_correct).length;
  const open = (dashboard?.alerts ?? []).filter((a) => a.type === 'misconception').length;
  const fixed = dashboard?.misconceptions_resolved ?? 0;
  const streak = today?.streak ?? 0;
  const begun = mastery.filter((m) => m.started !== false);
  const average = begun.length ? Math.round(begun.reduce((sum, m) => sum + m.mastery_score, 0) / begun.length) : null;
  const subjects = groupSubjects(mastery).length;
  const cardsTotal = today?.cards_total ?? 0;
  const cardsKnown = Math.max(0, cardsTotal - (today?.cards_due ?? 0));
  return (
    <div id="statTiles" className="stats">
      <Stat label={t('stat.mastery')} value={average === null ? 'New' : `${average}%`} help={MASTERY_HELP}
        note={!mastery.length ? 'Add notes to begin' : average === null ? 'Answer a question or rate a card to start' : `${begun.length} of ${mastery.length} topics started, ${subjects} subject${subjects === 1 ? '' : 's'}`} />
      <Stat label={t('stat.answers')} value={String(attempts.length)} note={attempts.length ? `${right} correct · ${attempts.length - right} to revisit` : 'Answer a question to see this'} />
      <Stat label="Cards known today" value={`${cardsKnown} / ${cardsTotal}`} note={cardsTotal ? 'From your flashcard decks' : 'Make cards in the Flashcards tab'} />
      <Stat label="Open misconceptions" value={plainCount(open)} tone={open ? 'accent-text' : null} note={open ? 'Worth clearing up next' : 'None open right now'} />
      <Stat label={t('stat.fixed')} value={String(fixed)} tone={fixed ? 'ok-text' : null} note={fixed ? 'Cleared by getting it right' : 'None cleared yet'} />
      <Stat label={t('stat.streak')} value={t(streak === 1 ? 'stat.day' : 'stat.days', { n: streak })} note={streak ? t('stat.streakNote') : 'Study today to start one'} />
    </div>
  );
}

/** Achievements: earned badges are lit; locked ones show how far along you are. Reloaded when the language changes (the names follow it). */
function Badges() {
  const { t, language } = useT();
  const [data, setData] = useState(null);
  useEffect(() => {
    let current = true;
    backend.badges().then((result) => { if (current) setData(result); }).catch(() => { /* a quiet failure: the last badges stay */ });
    return () => { current = false; };
  }, [language]);
  if (!data) return <div id="badges" className="badges" />;
  return (
    <div id="badges" className="badges">
      <p className="hint">{t('badges.earnedCount', { earned: data.earned, total: data.total })}</p>
      <ul className="badge-grid">
        {data.badges.map((b) => (
          <li key={b.id} className={`badge${b.earned ? ' is-earned' : ''}`}>
            <span className="badge-icon" aria-hidden="true"><Icon name={BADGE_ICONS[b.icon] ?? 'trophy'} size={22} /></span>
            <strong>{language === 'hindi' ? t(`badge.${b.id}`) : b.title}</strong>
            <span className="hint">{b.earned ? t('badges.earned') : language === 'hindi' ? t('badges.progress', { progress: b.progress, goal: b.goal }) : badgeProgressText(b)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Progress() {
  const { t } = useT();
  const block = (id, title, children, wide = false) => <section className={`block${wide ? ' wide' : ''}`} aria-labelledby={id}><h3 id={id}>{title}</h3>{children}</section>;
  return (
    <section id="panel-progress" className="panel" role="tabpanel" aria-labelledby="tab-progress">
      <div className="panel-head">
        <div>
          <p className="mono">{t('pg.progress')}</p>
          <h1 className="page-title"><span>{t('pg.biggerTitle')}</span><em>{t('punct.stop')}</em></h1>
          <p className="lead">{t('pg.progressText')}</p>
        </div>
        <MasteryRing />
        <StudyPack />
      </div>
      <StatTiles />
      <div className="two study-record"><WeekReport /><StudyDiary /></div>
      <MissionCard showWeakest />
      <div className="section"><div><span className="mono">{t('pg.map')}</span><h2 className="section-title">{t('pg.mapText')}</h2></div></div>
      <section className="block wide" aria-labelledby="h-map"><h3 id="h-map" className="visually-hidden">{t('progress.map')}</h3><ConceptMap /></section>
      <div className="two">
        <section className="card"><span className="mono">{t('pg.mastery')}</span><MasteryRows /></section>
        <section className="card"><span className="mono" id="h-mis">{t('progress.mistakes')}</span><Alerts /></section>
      </div>
      <div className="splitcta clay">
        <div><span className="mono">{t('pg.reality')}</span><h2>{t('pg.deck')}</h2><p>{t('pg.deckText')}</p>
          <button className="btn btn-primary" id="mockRoundBtn" type="button" onClick={requestMockRound}>{t('pg.mockStart')}</button></div>
        <div className="ppl" aria-hidden="true">{[{ left: '10%', top: '20%' }, { left: '45%', top: '5%' }, { right: '8%', top: '40%' }, { left: '28%', bottom: '4%' }].map((style, i) => <span key={i} style={style}><Icon name="user" size={24} /></span>)}</div>
      </div>
      <div className="progress-grid">
        {block('h-badges', t('pg.badges'), <Badges />, true)}
        {block('h-mock', t('pg.mockExam'), <MockExam />, true)}
        {block('h-chart', t('progress.chart'), <MasteryChart />, true)}
        {block('h-results', t('progress.results'), <Results />)}
        {block('h-hist', t('progress.recent'), <History />)}
        {block('h-log', t('progress.why'), <DecisionLog />, true)}
      </div>
    </section>
  );
}
