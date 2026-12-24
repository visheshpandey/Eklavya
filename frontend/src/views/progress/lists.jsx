// The text lists on Progress: open misconceptions, recent answers, viva and debate results, the agents' decision log, and the
// study mission card (also used in the Study room).
import { useSelector, useT } from '../../hooks.js';
import { selectDashboard, selectHistory, selectMission } from '../../../js/state/selectors.js';
import { plural, truncate } from '../../../js/lib/format.js';
import { weakestLine } from '../../../js/lib/weakest.js';
import { Icon } from '../../ui/Icon.jsx';
import { openTwin } from '../../ui/TwinPaper.jsx';

const LEVEL = { high: ['HIGH', 'lv-hi'], medium: ['MED', 'lv-md'], low: ['LOW', 'lv-lo'] };
const WINNER_KEY = { student: 'debate.youWon', eklavya: 'debate.eklavyaWon', draw: 'debate.draw' };

export function Alerts() {
  const dashboard = useSelector(selectDashboard);
  const { t } = useT();
  const open = dashboard?.alerts.filter((a) => a.type === 'misconception') ?? [];
  return (
    <ul id="alerts" className="list">
      {dashboard && open.length === 0 && <li className="empty">{dashboard.misconceptions_resolved ? `${plural(dashboard.misconceptions_resolved, 'misconception')} resolved. Nice work.` : 'No misconceptions detected yet.'}</li>}
      {open.map((a, i) => {
        const [word, tone] = LEVEL[a.severity] ?? LEVEL.medium;
        return <li key={i} className={`miss alert ${a.severity}`}><span className={`lvl ${tone}`}>{word}</span><div><b>{a.message}</b><small>{`${a.topic} · ${a.severity} confidence`}</small>{a.topic_id && <button className="btn btn-quiet btn-sm" type="button" onClick={() => openTwin({ topicId: a.topic_id })}>{t('tw.fromMistake')}</button>}</div></li>;
      })}
    </ul>
  );
}

export function History() {
  const history = useSelector(selectDashboard)?.quiz_history ?? [];
  return (
    <ul id="history" className="list history">
      {history.length === 0 && <li className="empty">Answer a quiz question and your history shows up here.</li>}
      {history.slice(0, 6).map((a, i) => (
        <li key={i} className={a.is_correct ? 'right' : 'wrong'}>
          <span className="verdict">{`${a.is_correct ? 'Correct' : 'Wrong'}: ${a.topic_name}`}</span><span>{truncate(a.question, 90)}</span><span className="delta">{`Mastery ${a.mastery_before}% to ${a.mastery_after}%`}</span>
        </li>
      ))}
    </ul>
  );
}

export function Results() {
  const history = useSelector(selectHistory);
  const { t } = useT();
  const items = [
    ...(history?.vivas ?? []).map((v) => ({ when: v.finished_at, icon: 'student', title: t('results.viva', { topic: v.topic ?? '' }), score: ` ${v.marks}/${v.out_of}`, improve: v.improve })),
    ...(history?.debates ?? []).map((d) => ({ when: d.finished_at, icon: 'scales', title: t('results.debate', { topic: d.topic ?? '' }), score: ` ${t(WINNER_KEY[d.winner] ?? 'debate.draw')} (${d.student_score} vs ${d.tutor_score})`, improve: d.improve })),
  ].sort((a, b) => String(b.when).localeCompare(String(a.when)));
  return (
    <ul id="results" className="list results">
      {items.length === 0 && <li className="empty">{t('results.empty')}</li>}
      {items.map((item, i) => <li key={i} className="result-item"><Icon name={item.icon} size={20} /><div><strong>{item.title}</strong><span className="result-score">{item.score}</span>{item.improve && <p className="hint">{item.improve}</p>}</div></li>)}
    </ul>
  );
}

/** One row of the log: which agent, what it saw, what it decided, what it did. */
export function Decision({ entry }) {
  return (
    <li><span className="agent">{entry.agent_name.replace('_', ' ')}</span><span className="obs">{`Saw: ${entry.observation}`}</span><span className="dec">{`Decided: ${entry.decision}`}</span>{entry.action_taken && <span className="act">{`Did: ${entry.action_taken}`}</span>}</li>
  );
}

export function DecisionLog() {
  const log = useSelector(selectDashboard)?.agent_log ?? [];
  return <ul id="log" className="list log" tabIndex={0} aria-labelledby="h-log">{log.slice(0, 8).map((entry, i) => <Decision key={i} entry={entry} />)}</ul>;
}

export function MissionCard({ id = 'mission', select = selectMission, heading = 'Next mission', showWeakest = false }) {
  const mission = useSelector(select);
  const dashboard = useSelector(selectDashboard);
  if (!mission) return <div id={id} className="mission" hidden />;
  const weakest = showWeakest ? weakestLine(dashboard?.mastery) : null;
  return (
    <div id={id} className="mission">
      <div className="mission-head"><p className="meta">{`${heading}, ${mission.duration_minutes} minutes`}</p>{mission.priority && <span className={`pill ${mission.priority.toLowerCase()}`}>{`${mission.priority} priority`}</span>}</div>
      {weakest && <p className="meta weakest">{weakest}</p>}
      <h3>{mission.title}</h3>
      <p>{mission.reason}</p>
      <ol className="tasks">{mission.tasks.map((task) => <li key={task}>{task}</li>)}</ol>
    </div>
  );
}
