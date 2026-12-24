// What appears while you study: the topic header, the whiteboard, the quiz question and its grade, the viva, the debate score
// and the end-of-test summary.
import { useEffect, useRef, useState } from 'react';
import { actions, session, showView, store } from '../../core.js';
import { useSelector, useT } from '../../hooks.js';
import { selectBoardIndex, selectBoards, selectCase, selectDashboard, selectDebateScores, selectMessages, selectPhase, selectQuestion, selectResult, selectSelectedTopicId, selectSummary, selectTopicDetail, selectVerdict, selectViva } from '../../../js/state/selectors.js';
import { round1 } from '../../../js/lib/format.js';
import { parseFormula } from '../../../js/lib/formula.js';
import { changeParts, changeText, masteryChange } from '../../../js/lib/mastery-change.js';
import { createFeedbackHold } from '../../../js/lib/feedback-hold.js';
import { feedbackLimitMs, feedbackMs } from '../../../js/lib/feedback-timing.js';
import { createAnswerGuard } from '../../../js/lib/answer-guard.js';
import { boardFoldedFor } from '../../../js/lib/board.js';
import { Icon } from '../../ui/Icon.jsx';
import { CaseReport } from '../../ui/CaseTalk.jsx';
import { Markdown } from '../../ui/Markdown.jsx';

export function TopicHeader() {
  const id = useSelector(selectSelectedTopicId);
  const topic = useSelector(selectTopicDetail);
  const dashboard = useSelector(selectDashboard);
  let body;
  if (id == null) body = <div className="empty-state"><strong>Pick a topic to study</strong><p>Choose one from your notes. Eklavya teaches it step by step, then tests you by voice. Or tap the microphone and ask anything.</p><button className="btn btn-secondary mobile-only" type="button" onClick={() => showView('library')}>Open my notes</button></div>;
  else if (!topic) body = <p className="empty">Opening the topic...</p>;
  else {
    const row = dashboard?.mastery.find((m) => m.topic_id === topic.topic_id);
    const mastery = round1(row ? row.mastery_score : topic.mastery);
    body = (
      <>
        <div className="study-top"><div className="study-id">
          <p className="study-crumb">{row ? `${row.document}  /  Topic` : 'Topic'}</p>
          <h2 className="study-title">{topic.topic_name}</h2>
          <p className="study-meta">
            <span className={`meta-chip ${mastery >= 60 ? 'is-ok' : 'is-warn'}`}>{`Mastery ${mastery}%`}</span>
            <span className="meta-chip">{topic.question_count ? `${topic.question_count} practice questions ready` : 'Test questions are written from your notes when the test starts'}</span>
            {topic.open_misconceptions.length > 0 && <span className="meta-chip is-brand"><Icon name="warning" size={12} />{`To fix: ${topic.open_misconceptions[0].misconception_text}`}</span>}
          </p>
        </div></div>
        <div className="study-details"><details className="notes">
          <summary><span className="summary-badge" aria-hidden="true"><Icon name="notebook" size={16} /></span><span className="summary-text">What your notes say</span><Icon name="caret-down" size={16} /></summary>
          <div className="notes-body">
            {topic.notes_are_related && <p className="notes-note">Nothing is filed under this topic, so these are the closest passages in your notes.</p>}
            {topic.notes.length ? topic.notes.map((n, i) => <div key={i}>{n.heading && !n.text.startsWith(n.heading) && <strong>{n.heading}</strong>}<span>{n.text}</span></div>) : <span>No notes were matched to this topic.</span>}
          </div>
        </details></div>
      </>
    );
  }
  return <div id="studyHeader" className="study-header">{body}</div>;
}

function Formula({ text, className }) {
  return (
    <p className={className} role="math" aria-label={text} translate="no">
      {parseFormula(text).map((part, i) => (
        <span key={i} style={{ display: 'contents' }}>
          {i > 0 && <span className="eq" aria-hidden="true">=</span>}
          {part.text != null ? <span className="term" aria-hidden="true">{part.text}</span> : <span className="frac" aria-hidden="true"><span className="num">{part.num}</span><span className="den">{part.den}</span></span>}
        </span>
      ))}
    </p>
  );
}

/** A line graph drawn from [[x label, y], ...]. */
function Graph({ board }) {
  const values = board.points.map((p) => p[1]);
  const low = Math.min(0, ...values);
  const span = Math.max(...values) - low || 1;
  const x = (i) => 30 + (i * 270) / (board.points.length - 1);
  const y = (v) => 140 - ((v - low) / span) * 120;
  const [xName, yName] = board.headers;
  return (
    <figure className="board-graph">
      <svg viewBox="0 0 320 170" role="img" aria-label={board.points.map(([label, v]) => `${label}: ${v}`).join(', ')}>
        <line className="axis" x1="30" y1="140" x2="305" y2="140" /><line className="axis" x1="30" y1="14" x2="30" y2="140" />
        <polyline className="line" points={board.points.map((p, i) => `${x(i)},${y(p[1])}`).join(' ')} />
        {board.points.map(([label, v], i) => <g key={i}><circle cx={x(i)} cy={y(v)} r="3.5" /><text x={x(i)} y={y(v) - 8} textAnchor="middle">{v}</text><text x={x(i)} y="156" textAnchor="middle">{label}</text></g>)}
      </svg>
      {(xName || yName) && <figcaption>{[yName, xName].filter(Boolean).join(' · ')}</figcaption>}
    </figure>
  );
}

function BoardBody({ board }) {
  if (board.kind === 'formula') {
    return <><Formula text={board.formula} className="formula" />{board.items.length > 0 && <ul className="board-where" aria-label="Where">{board.items.map((l) => <li key={l}>{l}</li>)}</ul>}{board.result && <div className="board-result"><span className="board-label">Example</span><Formula text={board.result} className="formula formula-sm" /></div>}</>;
  }
  if (board.kind === 'steps') {
    return <ol className="board-steps">{board.items.map((step, i) => { const n = i + 1; const state = !board.highlight ? '' : n < board.highlight ? ' is-done' : n === board.highlight ? ' is-now' : ''; return <li key={i} className={`board-step${state}`} aria-current={n === board.highlight ? 'step' : undefined}><span className="step-num" aria-hidden="true">{n}</span><span>{step}</span></li>; })}</ol>;
  }
  if (board.kind === 'flow') {
    return <ol className="board-flow">{board.items.map((item, i) => <li key={i}>{item}</li>)}</ol>;
  }
  if (board.kind === 'timeline') {
    return <ol className="board-timeline">{board.rows.map(([when, what], i) => <li key={i}><b>{when}</b><span>{what}</span></li>)}</ol>;
  }
  if (board.kind === 'graph') return <Graph board={board} />;
  if (board.kind !== 'table') return null;
  return <div className="board-table-wrap"><table className="board-table"><thead><tr>{board.headers.map((h, i) => (h ? <th key={i} scope="col">{h}</th> : <td key={i} />))}</tr></thead><tbody>{board.rows.map((row, r) => <tr key={r}>{row.map((cell, i) => (i === 0 ? <th key={i} scope="row">{cell}</th> : <td key={i}>{cell}</td>))}</tr>)}</tbody></table></div>;
}

export function Whiteboard() {
  const boards = useSelector(selectBoards);
  const index = useSelector(selectBoardIndex);
  const phase = useSelector(selectPhase);
  const [peek, setPeek] = useState(false);
  useEffect(() => { setPeek(false); }, [phase]);
  const board = boards[index];
  const folded = boardFoldedFor(phase) && !peek;
  return (
    <section id="board" className="board" aria-labelledby="board-title" hidden={!board}>
      {board && folded && <div className="board-folded"><span className="board-label">Whiteboard hidden during the test</span><button className="linkbtn" type="button" onClick={() => setPeek(true)}>Show whiteboard</button></div>}
      {board && !folded && (
        <>
          <div className="board-head"><span className="board-label">Whiteboard</span>
            {boards.length > 1 && <div className="board-history" role="group" aria-label="Earlier boards">{boards.map((b, i) => <button key={i} className="chip" type="button" title={b.title} aria-pressed={i === index} onClick={() => store.dispatch(actions.boardPicked(i))}>{b.title}</button>)}</div>}
          </div>
          <div key={`${index}:${board.title}:${board.kind}`} className={`board-card board-${board.kind} is-new`}><h2 className="board-title" id="board-title">{board.title}</h2><BoardBody board={board} /></div>
        </>
      )}
    </section>
  );
}

/** The question on screen with tappable options and its grade. A result stays readable for a moment after the next question arrives. */
export function QuizCard() {
  const [shown, setShown] = useState({ question: null, result: null });
  const [picked, setPicked] = useState(null);
  const [nexted, setNexted] = useState(false);
  const ref = useRef(shown);
  ref.current = shown;
  const hold = useRef(null);
  const guard = useRef(null);
  hold.current ??= createFeedbackHold();
  guard.current ??= createAnswerGuard();

  useEffect(() => {
    let tutorText = null;
    const offQuestion = store.select(selectQuestion, (question) => {
      if (question === ref.current.question) return;
      const apply = (next) => { ref.current = next; setShown(next); setPicked(null); setNexted(false); if (next.question) guard.current.arm(next.question); };
      if (!question) { hold.current.release(); apply({ question: null, result: null }); return; }
      hold.current.swap(() => apply({ question, result: selectResult(store.getState()) }));
    });
    const offResult = store.select(selectResult, (result) => {
      const current = ref.current;
      if (!current.question || !result) return;
      if (result.question_id != null && current.question.question_id !== result.question_id) return;
      const next = { ...current, result };
      ref.current = next; setShown(next);
      if (result.chosen) setPicked(result.chosen);
      hold.current.resultShown({ holdMs: feedbackMs(result.is_correct), maxHoldMs: feedbackLimitMs(result.is_correct) });
    });
    const offMessages = store.select(selectMessages, (messages) => {
      const text = [...messages].reverse().find((m) => m.role === 'tutor')?.text ?? null;
      if (text !== tutorText) { tutorText = text; hold.current.tutorSpoke(); }
    });
    return () => { offQuestion(); offResult(); offMessages(); };
  }, []);

  const { question, result } = shown;
  if (!question) return <div id="quizcard" className="quiz" hidden />;
  const optionState = (letter) => (!result ? (picked === letter ? ' picked' : '') : result.correct_answer === letter ? ' is-right' : result.chosen === letter && !result.is_correct ? ' is-wrong' : '');
  const change = result && (result.delta !== undefined ? result : masteryChange(result.before, result.after));
  const parts = change && changeParts(change);
  return (
    <div id="quizcard" className="quiz">
      <div className="quiz-head"><h3 className="quiz-count">{question.number ? `Question ${question.number} of ${question.total}` : 'Quiz question'}</h3><span className="quiz-topic">{question.topic}</span></div>
      <div className="q-text"><Markdown className="md q-md" text={question.question} /></div>
      <div className="opts" role="group" aria-label="Answer options">
        {(question.options ?? []).map((option) => {
          const letter = option.trim().charAt(0);
          return <button key={option} className={`opt${optionState(letter)}`} type="button" disabled={Boolean(result)} onClick={() => { if (!guard.current.allows(question)) return; setPicked(letter); session.answer(letter); }}><Markdown as="span" inline text={option} /></button>;
        })}
      </div>
      <p className="hint">Say your answer out loud, or choose an option.</p>
      {result && (
        <div className={`result ${result.is_correct ? 'ok' : 'bad'}`} role="status">
          <div className="hold-line" style={{ '--hold-ms': `${feedbackMs(result.is_correct)}ms` }} aria-hidden="true" />
          <div className="result-main">
            <div className="result-title"><Icon name={result.is_correct ? 'check-circle' : 'warning'} size={30} />{result.is_correct ? 'Correct' : 'Not quite'}</div>
            <p className="result-mastery">{`${result.topic} mastery `}<span className="was">{parts.was}</span> → <b className="mastery-num">{parts.now}</b><span className={`delta ${change.delta >= 0 ? 'up' : 'down'}`}>{` (${parts.delta})`}</span></p>
          </div>
          {result.misconception && <p>{`Misconception: ${result.misconception.text}`}</p>}
          {result.misconceptions_resolved > 0 && <p className="resolved">Misconception resolved</p>}
          {question.total && question.number < question.total && <button className="btn btn-primary btn-sm next-q" type="button" disabled={nexted} onClick={() => { setNexted(true); hold.current.release(); session.nextQuestion(); }}>Next question →</button>}
        </div>
      )}
    </div>
  );
}

const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function VivaTimer({ question }) {
  const { t } = useT();
  const [deadline] = useState(() => Date.now() + question.seconds * 1000);
  const [left, setLeft] = useState(question.seconds);
  useEffect(() => { const timer = setInterval(() => setLeft(Math.max(0, Math.round((deadline - Date.now()) / 1000))), 1000); return () => clearInterval(timer); }, [deadline]);
  return <div className="viva-timer"><div className="viva-timer-bar" aria-hidden="true"><span style={{ width: `${(100 * left) / question.seconds}%` }} /></div><span className="viva-timer-text hint">{left ? t('viva.timeLeft', { s: left }) : t('viva.timeUp')}</span></div>;
}

export function VivaCard() {
  const viva = useSelector(selectViva);
  const { t } = useT();
  if (!viva) return <section id="viva" className="quiz viva" aria-label="Viva" hidden />;
  const r = viva.report;
  const q = viva.question;
  return (
    <section id="viva" className="quiz viva" aria-label="Viva">
      {r ? (
        <div className="viva-report" role="status">
          <h3 className="block-title"><Icon name="student" size={20} />{t('viva.report')}</h3>
          <p className="viva-score"><strong>{fmt(r.marks)}</strong>{` / ${r.out_of}`}</p>
          <div className="meter" role="img" aria-label={`${r.percent}%`}><span style={{ width: `${r.percent}%` }} /></div>
          {r.strengths && <p><strong>{`${t('viva.good')}: `}</strong>{r.strengths}</p>}
          {r.improve && <p><strong>{`${t('viva.improve')}: `}</strong>{r.improve}</p>}
          <ol className="viva-answers">{r.answers.map((a, i) => <li key={i}><span className="viva-q">{a.question}</span><span className="hint">{`${fmt(a.mark)}/2 · ${a.feedback}`}</span></li>)}</ol>
        </div>
      ) : (
        <div className="viva-question">
          <div className="quiz-head"><h3 className="quiz-count"><Icon name="student" size={20} />{q ? t('viva.question', { n: q.number, total: q.total }) : t('viva.title')}</h3>{q?.topic && <span className="quiz-topic">{q.topic}</span>}</div>
          {q && <p className="q-text">{q.question}</p>}
          {q && !viva.marks.some((m) => m.number === q.number) && <VivaTimer key={q.number} question={q} />}
          {viva.marks.length > 0 && <div className="viva-marks"><span className="hint">{t('viva.marks')}</span><ol className="viva-mark-list">{[...viva.marks].sort((a, b) => a.number - b.number).map((m) => <li key={m.number} className={`viva-mark mark-${m.mark >= 1.5 ? 'good' : m.mark >= 1 ? 'ok' : 'low'}`} title={m.feedback}>{`${m.number}: ${fmt(m.mark)}/${m.out_of}`}</li>)}</ol><p className="viva-feedback">{viva.marks.at(-1).feedback}</p></div>}
        </div>
      )}
    </section>
  );
}

export function CaseCard() {
  const run = useSelector(selectCase);
  const { t } = useT();
  if (!run) return <section id="caseCard" className="quiz viva" aria-label={t('cs.title')} hidden />;
  return (
    <section id="caseCard" className="quiz viva" aria-label={t('cs.title')}>
      <div className="quiz-head"><h3 className="quiz-count"><Icon name="user" size={20} />{run.person || t('cs.title')}</h3><span className="quiz-topic">{t('cs.goals', { met: run.met, total: run.total })}</span></div>
      {run.role && <p className="hint">{t('cs.you', { role: run.role })}</p>}
      {run.report ? <CaseReport report={run.report} /> : <p className="hint">{t('cs.learnOnly')}</p>}
    </section>
  );
}

export function DebateScore() {
  const scores = useSelector(selectDebateScores);
  const verdict = useSelector(selectVerdict);
  const { t } = useT();
  const last = scores.at(-1);
  const title = verdict && ({ student: 'debate.youWon', eklavya: 'debate.eklavyaWon', draw: 'debate.draw' }[verdict.winner] ?? 'debate.draw');
  return (
    <section id="debateScore" className="quiz debate-score" aria-label="Debate score" hidden={!last && !verdict}>
      {last && (
        <div className="debate-meter">
          <div className="quiz-head"><h3 className="quiz-count"><Icon name="scales" size={20} />{t('debate.score')}</h3><span className="quiz-topic">{t('debate.average', { n: last.average })}</span></div>
          <div className="meter meter-lg" role="img" aria-label={t('debate.average', { n: last.average })}><span style={{ width: `${last.average * 10}%` }} /></div>
          <p className="hint">{`${t('debate.round', { n: last.round })}${last.note ? ` · ${last.note}` : ''}`}</p>
          {['evidence', 'logic', 'rebuttal'].map((part) => <div className="score-row" key={part}><span className="score-label">{t(`debate.${part}`)}</span><div className="meter" role="img" aria-label={`${t(`debate.${part}`)} ${last[part]} / 10`}><span style={{ width: `${last[part] * 10}%` }} /></div><span className="score-value">{last[part]}</span></div>)}
        </div>
      )}
      {verdict && (
        <div className={`debate-verdict winner-${verdict.winner}`} role="status">
          <h3 className="block-title"><Icon name="trophy" size={20} />{t('debate.verdict')}</h3>
          <p className="verdict-title">{t(title)}</p>
          <p className="hint">{t('debate.scores', { you: verdict.student_score, eklavya: verdict.eklavya_score })}</p>
          {verdict.strength && <p><strong>{`${t('debate.best')}: `}</strong>{verdict.strength}</p>}
          {verdict.improve && <p><strong>{`${t('debate.next')}: `}</strong>{verdict.improve}</p>}
        </div>
      )}
    </section>
  );
}

export function SummaryCard() {
  const summary = useSelector(selectSummary);
  const { t } = useT();
  if (!summary) return <div id="summary" className="summary" hidden />;
  return (
    <div id="summary" className="summary">
      <div className="quiz-head"><h3 className="quiz-count">{t('sum.complete')}</h3><span className="quiz-topic">{summary.topic}</span></div>
      <p className="score">{t('sum.score', { correct: summary.correct, total: summary.total })}</p>
      <p>{t('sum.mastery', { change: changeText(masteryChange(summary.mastery_before, summary.mastery_after)) })}</p>
      {summary.misconceptions.length > 0 && <div><p>{t('sum.fix')}</p><ul>{summary.misconceptions.map((m) => <li key={m}>{m}</li>)}</ul></div>}
      {summary.resolved > 0 && <p className="resolved">{t('sum.resolved', { n: summary.resolved })}</p>}
    </div>
  );
}
