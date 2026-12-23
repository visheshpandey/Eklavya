// Mock exam: a timed paper across all your topics. One dialog, three steps: choose a length, answer, read the report.
// The server grades; the timer here only reminds and hands the paper in at zero.
import { useCallback, useEffect, useRef, useState } from 'react';
import { backend, bus, home, notes } from '../../core.js';
import { Markdown } from '../../ui/Markdown.jsx';
import { Report, openWritten } from '../../ui/WrittenPractice.jsx';
import { useSelector, useT } from '../../hooks.js';
import { selectDashboard } from '../../../js/state/selectors.js';
import { groupSubjects } from '../../../js/lib/subjects.js';

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function ExamDialog({ onClose, onDone }) {
  const { t } = useT();
  const dialog = useRef(null);
  const [stage, setStage] = useState('setup');   // setup | busy | exam | report
  const [exam, setExam] = useState(null);
  const [answers, setAnswers] = useState({});
  const [index, setIndex] = useState(0);
  const [left, setLeft] = useState(0);
  const [message, setMessage] = useState('');
  const [report, setReport] = useState(null);
  const [count, setCount] = useState(10);
  const [minutes, setMinutes] = useState(15);
  const [subjectId, setSubjectId] = useState('');   // '' = every subject
  const subjects = groupSubjects(useSelector(selectDashboard)?.mastery ?? []).filter((s) => s.subjectId);

  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => { dialog.current.querySelector('#exam-title')?.scrollIntoView({ block: 'nearest' }); }, [index, stage]);   // the next question starts in view
  useEffect(() => {
    if (stage !== 'exam') return;
    const timer = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(timer);
  }, [stage]);

  const hand = async () => {
    setStage('busy');
    try { setReport(await backend.submitMockExam(exam.exam_id, answers)); setStage('report'); onDone(); }
    catch (error) { setMessage(error.message); setStage('exam'); }
  };
  useEffect(() => { if (stage === 'exam' && left <= 0) hand(); }, [left, stage]);

  const start = async (event) => {
    event.preventDefault();
    setStage('busy'); setMessage('');
    try {
      const made = await backend.startMockExam(count, minutes, subjectId ? Number(subjectId) : null);
      setExam(made); setAnswers({}); setIndex(0); setLeft(made.minutes * 60); setStage('exam');
    } catch (error) { setMessage(error.message); setStage('setup'); }
  };

  const q = exam?.questions[index];
  const close = () => dialog.current.close();
  const title = stage === 'busy' ? 'One moment…' : stage === 'setup' ? 'Mock exam' : stage === 'exam' ? `Question ${index + 1} of ${exam.total}` : 'Your score';
  return (
    <dialog id="exam" className="auth exam" aria-labelledby="exam-title" ref={dialog} onClose={onClose}
      onCancel={(e) => { if (stage === 'exam' || stage === 'busy') e.preventDefault(); }}>
      <div className={`auth-card${stage === 'busy' ? '' : ' exam-card'}`}>
        <h2 id="exam-title">{title}</h2>
        {stage === 'busy' && <p className="hint" role="status">{exam ? 'Marking your paper.' : 'Getting your questions ready. This can take a little while.'}</p>}
        {stage === 'setup' && (
          <form className="auth-form" onSubmit={start}>
            <label className="auth-field" htmlFor="exam-count"><span>Length</span><select id="exam-count" className="select" value={count} onChange={(e) => setCount(Number(e.target.value))}>{[5, 10, 15, 20].map((n) => <option key={n} value={n}>{`${n} questions`}</option>)}</select></label>
            <label className="auth-field" htmlFor="exam-time"><span>Time</span><select id="exam-time" className="select" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{[5, 10, 15, 30, 45].map((n) => <option key={n} value={n}>{`${n} minutes`}</option>)}</select></label>
            {subjects.length > 1 && <label className="auth-field" htmlFor="exam-subject"><span>{t('exam.subject')}</span><select id="exam-subject" className="select" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">{t('exam.allSubjects')}</option>{subjects.map((s) => <option key={s.id} value={s.subjectId}>{s.name}</option>)}</select></label>}
            <p className="hint">Questions come from all your notes, weakest topics first. Leave one blank and it counts as wrong.</p>
            <p className="auth-error" role="alert" hidden={!message}>{message}</p>
            <button className="btn btn-primary btn-lg" type="submit">Start the exam</button>
            <button className="link-btn" type="button" onClick={close}>Not now</button>
          </form>
        )}
        {stage === 'exam' && (
          <div className="exam-body">
            {exam.total < exam.requested && <p className="hint">{t('exam.fewer', { n: exam.total })}</p>}
            <p className="exam-clock-row"><span className="meta-chip">{q.topic}</span><span id="exam-clock" className={`exam-clock${left <= 60 ? ' is-low' : ''}`} role="timer">{clock(Math.max(0, left))}</span></p>
            <div className="exam-q"><Markdown className="md q-md" text={q.question} /></div>
            <div className="choices">{q.options.map((text) => { const letter = text.trim()[0]; return <button key={letter} className={`choice${answers[q.position] === letter ? ' is-picked' : ''}`} type="button" aria-pressed={answers[q.position] === letter} onClick={() => setAnswers({ ...answers, [q.position]: letter })}><Markdown as="span" inline text={text} /></button>; })}</div>
            <p className="auth-error" role="alert" hidden={!message}>{message}</p>
            <div className="exam-nav">
              <button className="btn btn-secondary" type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</button>
              {index < exam.total - 1 ? <button className="btn btn-secondary" type="button" onClick={() => setIndex(index + 1)}>Next</button>
                : <button className="btn btn-primary" type="button" onClick={hand}>{`Hand in (${Object.keys(answers).length} of ${exam.total} answered)`}</button>}
            </div>
          </div>
        )}
        {stage === 'report' && (
          <div className="exam-body">
            <p className="exam-score">{`${report.percent}%`}</p>
            <p className="hint">{`${report.correct} of ${report.total} right, ${report.answered} answered${report.seconds ? `, ${clock(report.seconds)} used` : ''}`}</p>
            <p>{report.weak_topics.length ? `Work on next: ${report.weak_topics.join(', ')}.` : 'Every topic is looking solid.'}</p>
            <ul className="list">{report.topics.map((tp) => <li className="exam-topic" key={tp.topic}><span>{tp.topic}</span><strong>{`${tp.correct}/${tp.total}`}</strong>{tp.correct < tp.total && <button className="btn btn-quiet btn-sm" type="button" onClick={() => { close(); openWritten({ topicId: tp.topic_id }); }}>{t('wr.practise')}</button>}</li>)}</ul>
            <details className="doubt"><summary>Review every question</summary>
              {report.review.map((item) => (
                <div key={item.position} className={`exam-review ${item.is_correct ? 'is-right' : 'is-wrong'}`}>
                  <div className="exam-q"><Markdown className="md q-md" text={`${item.position}. ${item.question}`} /></div>
                  <p className="hint">{item.answer ? `You chose ${item.answer}. Correct: ${item.correct}.` : `Not answered. Correct: ${item.correct}.`}</p>
                  {item.explanation && <p className="hint">{item.explanation}</p>}
                  <Report kind="quiz" refId={item.question_id} />
                </div>
              ))}
            </details>
            <button className="btn btn-primary btn-lg" type="button" onClick={close}>Done</button>
          </div>
        )}
      </div>
    </dialog>
  );
}

export function MockExam() {
  const [past, setPast] = useState([]);
  const [open, setOpen] = useState(false);
  const refresh = useCallback(async () => { try { setPast((await backend.mockExams()).exams); } catch { /* keeps the last list */ } }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {   // the command menu's "Take a mock exam"
    const start = () => { bus.mockExam = false; setOpen(true); };
    if (bus.mockExam) start();
    document.addEventListener('eklavya:mock-exam', start);
    return () => document.removeEventListener('eklavya:mock-exam', start);
  }, []);
  return (
    <div id="mock" className="mock">
      <p className="hint">A timed paper across all your topics, marked at the end with a score for each topic.</p>
      <button className="btn btn-primary" type="button" onClick={() => setOpen(true)}>Take a mock exam</button>
      {past.length > 0 && <ul className="list mock-history">{past.slice(0, 5).map((e) => <li className="mock-row" key={e.exam_id}><strong>{`${e.percent}%`}</strong><span className="hint">{`${e.correct} of ${e.total} right`}</span></li>)}</ul>}
      {open && <ExamDialog onClose={() => setOpen(false)} onDone={() => { notes.refresh(); home.refresh(); refresh(); }} />}
    </div>
  );
}
