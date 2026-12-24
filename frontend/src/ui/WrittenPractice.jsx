// Written exam practice: a question of 1 to 20 marks (typed, spoken or photographed answer) or a whole written paper with a timer.
// Open it from anywhere with openWritten({ topicId }) or openWritten({ subjectId }).
import { useEffect, useRef, useState } from 'react';
import { backend, notifier } from '../core.js';
import { useT } from '../hooks.js';
import { createDictation } from '../../js/lib/dictation.js';
import { shrinkPhoto } from '../../js/services/photo.js';
import { Markdown } from './Markdown.jsx';

export const openWritten = (detail) => document.dispatchEvent(new CustomEvent('eklavya:written', { detail }));
const PATTERNS = [{ id: 'short', label: '5 × 2', pattern: [[5, 2]] }, { id: 'mixed', label: '5 × 2 + 3 × 5', pattern: [[5, 2], [3, 5]] }, { id: 'long', label: '4 × 5 + 2 × 10', pattern: [[4, 5], [2, 10]] }];
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Report({ kind, refId }) {
  const { t } = useT();
  const [sent, setSent] = useState(false);
  if (sent) return <p className="hint" role="status">{t('wr.reported')}</p>;
  return <button className="btn btn-quiet btn-sm" type="button" onClick={async () => { try { await backend.report(kind, refId); setSent(true); } catch (err) { notifier.error(err); } }}>{t('wr.report')}</button>;
}

function Result({ result, questionId }) {
  const { t } = useT();
  return (
    <div className="wr-result" role="status">
      <p className="wr-score">{t('wr.score', { score: result.score, max: result.max })}</p>
      <p className="hint">{result.note}</p>
      {result.covered.length > 0 && <><h4>{t('wr.covered')}</h4><ul>{result.covered.map((p) => <li key={p.id}>{p.text}{p.quote && <small>{` “${p.quote}”`}</small>}</li>)}</ul></>}
      {result.missing.length > 0 && <><h4>{t('wr.missing')}</h4><ul>{result.missing.map((p) => <li key={p.id}>{p.text}</li>)}</ul></>}
      <h4>{t('wr.model')}</h4>
      <Markdown text={result.model_answer} />
      <Report kind="marks" refId={questionId} />
    </div>
  );
}

function AnswerBox({ value, onChange, via, setVia, disabled }) {
  const { t, language } = useT();
  const [listening, setListening] = useState(false);
  const [reading, setReading] = useState(false);
  const dictation = useRef(null);
  const camera = useRef(null);
  const latest = useRef(value);
  latest.current = value;
  if (!dictation.current) dictation.current = createDictation({ getLanguage: () => language, onText: (text) => { onChange(text); setVia('spoken'); }, onState: (state) => setListening(state === 'listening') });
  useEffect(() => () => dictation.current?.stop(), []);
  const photo = async (file) => {
    if (!file) return;
    setReading(true);
    try {
      const small = await shrinkPhoto(file);
      const blob = await (await fetch(small.previewUrl)).blob();
      const { text } = await backend.readAnswerPhoto(blob);
      onChange(text);
      setVia('photo');
    } catch (err) { notifier.error(err); } finally { setReading(false); }
  };
  return (
    <div className="wr-answer">
      {via === 'photo' && <p className="hint">{t('wr.check')}</p>}
      <textarea className="field" rows={8} maxLength={6000} value={value} disabled={disabled || reading} placeholder={reading ? t('wr.reading') : t('wr.placeholder')}
        aria-label={t('wr.placeholder')} onChange={(e) => { onChange(e.target.value); if (via !== 'photo') setVia('typed'); }} />
      <div className="wr-tools">
        {dictation.current.available() && <button className="btn btn-secondary btn-sm" type="button" disabled={disabled || reading} aria-pressed={listening}
          onClick={() => (listening ? dictation.current.stop() : dictation.current.start(latest.current))}>{listening ? t('wr.stop') : t('wr.speak')}</button>}
        <button className="btn btn-secondary btn-sm" type="button" disabled={disabled || reading} onClick={() => camera.current.click()}>{t('wr.photo')}</button>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label={t('wr.photo')} onChange={(e) => { const [f] = e.target.files; e.target.value = ''; photo(f); }} />
      </div>
    </div>
  );
}

function OneQuestion({ topicId }) {
  const { t } = useT();
  const [marks, setMarks] = useState(5);
  const [q, setQ] = useState(null);
  const [answer, setAnswer] = useState('');
  const [via, setVia] = useState('typed');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const shownAt = useRef(0);   // how long the answer took goes into the study record
  const run = async (task) => { setBusy(true); try { await task(); } catch (err) { notifier.error(err); } finally { setBusy(false); } };
  const get = () => run(async () => { setQ(await backend.writtenQuestion(topicId, marks)); setAnswer(''); setVia('typed'); setResult(null); shownAt.current = Date.now(); });
  const submit = () => run(async () => setResult(await backend.writtenAnswer(q.question_id, answer, via, Math.min(3600, Math.round((Date.now() - shownAt.current) / 1000)))));
  if (!q) {
    return (
      <>
        <fieldset className="wr-marks"><legend>{t('wr.pickMarks')}</legend>
          {[2, 5, 10].map((n) => <button key={n} type="button" className="btn btn-secondary" aria-pressed={marks === n} onClick={() => setMarks(n)}>{t('wr.marks', { n })}</button>)}
          <select className="select" aria-label={t('wr.otherMarks')} value={marks} onChange={(e) => setMarks(Number(e.target.value))}>
            {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{t('wr.marks', { n })}</option>)}
          </select></fieldset>
        <button className="btn btn-primary" type="button" disabled={busy} onClick={get}>{busy ? t('wr.marking') : t('wr.get')}</button>
      </>
    );
  }
  return (
    <>
      <p className="wr-meta"><span className="meta-chip">{t('wr.marks', { n: q.marks })}</span><span className="meta-chip">{q.source === 'paper' ? t('wr.fromPaper') : t('wr.new')}</span>{q.topic && <span className="meta-chip">{q.topic}</span>}</p>
      <p className="wr-question">{q.question}</p>
      {!result && <><AnswerBox value={answer} onChange={setAnswer} via={via} setVia={setVia} disabled={busy} />
        <button className="btn btn-primary" type="button" disabled={busy || !answer.trim()} onClick={submit}>{busy ? t('wr.marking') : t('wr.submit')}</button>
        <Report kind="question" refId={q.question_id} /></>}
      {result && <><Result result={result} questionId={q.question_id} />
        <button className="btn btn-primary" type="button" disabled={busy} onClick={get}>{t('wr.another')}</button></>}
    </>
  );
}

function WholePaper({ subjectId }) {
  const { t } = useT();
  const [pattern, setPattern] = useState('mixed');
  const [mine, setMine] = useState([]);   // the marks of the student's own newest old paper
  useEffect(() => { backend.paperAnalysis(subjectId).then((a) => { if (a.pattern?.length) { setMine(a.pattern); setPattern('mine'); } }).catch(() => {}); }, [subjectId]);
  const choices = mine.length ? [{ id: 'mine', label: `${t('wr.likeMine')} (${mine.map(([c, m]) => `${c} × ${m}`).join(' + ')})`, pattern: mine }, ...PATTERNS] : PATTERNS;
  const [paper, setPaper] = useState(null);
  const [answers, setAnswers] = useState({});
  const [results, setResults] = useState(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const handed = useRef(false);
  const start = async () => {
    setBusy(true);
    try { const made = await backend.writtenPaper(subjectId, choices.find((p) => p.id === pattern).pattern); setPaper(made); setLeft(Math.round(made.total_marks * 1.5) * 60); handed.current = false; }
    catch (err) { notifier.error(err); } finally { setBusy(false); }
  };
  const hand = async () => {
    if (handed.current) return;
    handed.current = true;
    setBusy(true);
    const out = {};
    const used = Math.max(0, Math.round(paper.total_marks * 1.5) * 60 - Math.max(0, left));   // the sitting is counted once, with the last answer
    const lastAnswered = paper.questions.filter((q) => (answers[q.question_id] ?? '').trim()).at(-1)?.question_id;
    for (const q of paper.questions) {
      const text = (answers[q.question_id] ?? '').trim();
      try { out[q.question_id] = text ? await backend.writtenAnswer(q.question_id, text, 'typed', q.question_id === lastAnswered ? used : 0) : { score: 0, max: q.marks, note: '', covered: [], missing: [], model_answer: '' }; }
      catch (err) { notifier.error(err); out[q.question_id] = { score: 0, max: q.marks, note: '', covered: [], missing: [], model_answer: '' }; }
    }
    setResults(out);
    setBusy(false);
  };
  useEffect(() => {
    if (!paper || results) return undefined;
    const timer = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(timer);
  }, [paper, results]);
  useEffect(() => { if (paper && !results && left <= 0) hand(); }, [left]);   // time is up: the paper goes in as it is
  if (!paper) {
    return (
      <>
        <fieldset className="wr-marks"><legend>{t('wr.paperPick')}</legend>
          {choices.map((p) => <button key={p.id} type="button" className="btn btn-secondary" aria-pressed={pattern === p.id} onClick={() => setPattern(p.id)}>{p.label}</button>)}</fieldset>
        <button className="btn btn-primary" type="button" disabled={busy} onClick={start}>{busy ? t('wr.marking') : t('wr.paperStart')}</button>
      </>
    );
  }
  const total = results ? paper.questions.reduce((sum, q) => sum + results[q.question_id].score, 0) : 0;
  return (
    <>
      {!results && <p className="exam-clock-row"><span className={`exam-clock${left <= 60 ? ' is-low' : ''}`} role="timer">{t('wr.timeLeft', { time: clock(Math.max(0, left)) })}</span></p>}
      {results && <p className="wr-score">{t('wr.paperTotal', { score: total, max: paper.total_marks })}</p>}
      {paper.questions.map((q, i) => (
        <section key={q.question_id} className="wr-item">
          <p className="wr-meta"><span className="meta-chip">{`${i + 1}.`}</span><span className="meta-chip">{t('wr.marks', { n: q.marks })}</span></p>
          <p className="wr-question">{q.question}</p>
          {!results && <AnswerBox value={answers[q.question_id] ?? ''} onChange={(text) => setAnswers((a) => ({ ...a, [q.question_id]: text }))} via="typed" setVia={() => {}} disabled={busy} />}
          {results && <Result result={results[q.question_id]} questionId={q.question_id} />}
        </section>
      ))}
      {!results && <button className="btn btn-primary" type="button" disabled={busy} onClick={hand}>{busy ? t('wr.marking') : t('wr.paperSubmit')}</button>}
    </>
  );
}

export function WrittenPractice() {
  const { t } = useT();
  const dialog = useRef(null);
  const [target, setTarget] = useState(null);   // {topicId} or {subjectId}
  useEffect(() => {
    const open = (event) => setTarget(event.detail);
    document.addEventListener('eklavya:written', open);
    return () => document.removeEventListener('eklavya:written', open);
  }, []);
  useEffect(() => { if (target && !dialog.current.open) dialog.current.showModal(); if (!target && dialog.current.open) dialog.current.close(); }, [target]);
  return (
    <dialog className="written-dialog" aria-labelledby="wr-title" ref={dialog} onClose={() => setTarget(null)}>
      {target && (
        <div className="wr-body">
          <h2 id="wr-title">{target.subjectId ? t('wr.paperTitle') : t('wr.title')}</h2>
          {target.subjectId ? <WholePaper subjectId={target.subjectId} /> : <OneQuestion topicId={target.topicId} />}
          <button className="btn btn-quiet" type="button" onClick={() => setTarget(null)}>{t('wr.close')}</button>
        </div>
      )}
    </dialog>
  );
}
