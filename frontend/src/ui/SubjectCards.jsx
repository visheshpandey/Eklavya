// Subjects: one card per subject with its exam date, "ready" estimate, units and files; a "New subject" form; a subject picker for uploads.
import { useEffect, useRef, useState } from 'react';
import { backend, notes, notifier } from '../core.js';
import { useT } from '../hooks.js';
import { openWritten } from './WrittenPractice.jsx';

/** Runs a subject call and hands its new overview to the screen; a failure shows as the usual toast. */
function useChange(setOverview) {
  return async (call) => {
    try { setOverview(await call()); return true; } catch (err) { notifier.error(err); return false; }
  };
}

export function SubjectPicker({ overview, value, onChange }) {
  const { t } = useT();
  if (!overview?.subjects?.length) return null;
  return (
    <label className="subject-pick"><span>{t('subj.pick')}</span>
      <select className="field" value={value ?? ''} onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}>
        <option value="">{t('subj.auto')}</option>
        {overview.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
  );
}

function examText(subject, t) {
  if (!subject.exam_date) return t('subj.examNone');
  const n = subject.days_left;
  if (n < 0) return t('subj.past');
  if (n === 0) return t('subj.today');
  return t(n === 1 ? 'subj.daysLeft.one' : 'subj.daysLeft', { n });
}

/** Old question papers of a subject: add one (file or pasted text), see what is asked most, practise it in writing. */
function Papers({ subject }) {
  const { t } = useT();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const file = useRef(null);
  const load = () => backend.paperAnalysis(subject.id).then(setData).catch(() => {});
  useEffect(() => { load(); }, [subject.id]);
  const add = async (task) => {
    setBusy(true);
    try { const made = await task(); notifier.success(t('papers.found', { n: made.questions })); setText(''); setPasting(false); await load(); } catch (err) { notifier.error(err); } finally { setBusy(false); }
  };
  return (
    <div className="papers">
      <h3 className="subject-sub">{t('papers.title')}</h3>
      {data && data.papers_total === 0 && <p className="hint">{t('papers.none')}</p>}
      {data?.topics.map((tp) => (
        <div key={tp.topic_id ?? tp.topic} className="paper-row"><span>{tp.topic}</span><small>{t('papers.asked', { n: tp.papers, total: data.papers_total, marks: tp.marks })}</small>
          {tp.topic_id && <button className="btn btn-quiet btn-sm" type="button" onClick={() => openWritten({ topicId: tp.topic_id })}>{t('wr.practise')}</button>}</div>
      ))}
      {data?.missing_from_notes.length > 0 && <p className="hint">{`${t('papers.missing')}: ${data.missing_from_notes.map((m) => m.topic).join(', ')}`}</p>}
      {data?.repeated.length > 0 && <><strong>{t('papers.repeated')}</strong>{data.repeated.map((r) => <div key={r.question} className="paper-row"><span>{r.question}</span><small>{t('papers.times', { n: r.times })}</small></div>)}</>}
      {data?.papers.map((p) => <div key={p.id} className="paper-row"><span>{`${p.title}${p.year ? ` (${p.year})` : ''}`}</span>
        <button className="btn btn-danger-quiet btn-sm" type="button" aria-label={`${t('papers.remove')}: ${p.title}`} onClick={async () => { await backend.deletePaper(p.id); load(); }}>{t('papers.remove')}</button></div>)}
      {data?.papers_total > 0 && <p className="hint">{t('papers.note')}</p>}
      <div className="subject-add">
        <button className="btn btn-secondary btn-sm" type="button" disabled={busy} onClick={() => file.current.click()}>{busy ? t('papers.reading') : t('papers.upload')}</button>
        <button className="btn btn-secondary btn-sm" type="button" disabled={busy} aria-expanded={pasting} onClick={() => setPasting(!pasting)}>{t('papers.paste')}</button>
        {subject.topics_total > 0 && <button className="btn btn-primary btn-sm" type="button" onClick={() => openWritten({ subjectId: subject.id })}>{t('wr.practiseSubject')}</button>}
        <input ref={file} type="file" hidden accept=".pdf,.pptx,.docx,.txt,.md,image/*" aria-label={t('papers.upload')} onChange={(e) => { const [f] = e.target.files; e.target.value = ''; if (f) add(() => backend.uploadPaper(f, subject.id)); }} />
      </div>
      {pasting && <form className="link-form" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 30) add(() => backend.paperText(subject.id, text)); }}>
        <textarea className="field" rows={6} maxLength={400000} required minLength={30} aria-label={t('papers.paste')} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{t('subj.add')}</button></form>}
    </div>
  );
}

function Subject({ subject, subjects, change }) {
  const { t } = useT();
  const [unit, setUnit] = useState('');
  const topicChip = (topic) => (
    <button key={topic.topic_id} type="button" className="subject-topic" onClick={() => notes.openTopic(topic.topic_id)}>
      {topic.topic_name}<small>{topic.started ? ` ${topic.mastery}%` : ''}</small>
    </button>
  );
  return (
    <article className="subject-card" aria-label={subject.name}>
      <header className="subject-head">
        <label className="visually-hidden" htmlFor={`sn-${subject.id}`}>{t('subj.name')}</label>
        <input id={`sn-${subject.id}`} className="field subject-name" defaultValue={subject.name} maxLength={80}
          onBlur={(event) => { const name = event.target.value.trim(); if (name && name !== subject.name) change(() => backend.changeSubject(subject.id, { name })); }} />
        <div className="subject-ready" aria-label={subject.ready === null ? t('subj.notStarted') : t('subj.ready', { n: subject.ready })}>
          <strong>{subject.ready === null || subject.topics_started === 0 ? '0%' : `${subject.ready}%`}</strong>
          <small>{t('subj.readyNote')}</small>
        </div>
      </header>
      <div className="subject-exam">
        <label htmlFor={`sd-${subject.id}`}>{t('subj.exam')}</label>
        <input id={`sd-${subject.id}`} className="field" type="date" value={subject.exam_date ?? ''}
          onChange={(event) => change(() => backend.changeSubject(subject.id, { exam_date: event.target.value }))} />
        <span className="subject-days">{examText(subject, t)}</span>
      </div>
      <p className="hint">{t('subj.topics', { started: subject.topics_started, total: subject.topics_total })}</p>
      <h3 className="subject-sub">{t('subj.units')}</h3>
      {subject.units.length === 0 && <p className="hint">{t('subj.noUnits')}</p>}
      {subject.units.map((u) => (
        <div key={u.id} className="subject-unit"><strong>{u.name}</strong><div className="subject-topics">{u.topics.map(topicChip)}</div></div>
      ))}
      {subject.loose_topics.length > 0 && <div className="subject-unit"><strong>{subject.units.length ? t('subj.loose') : t('subj.topicsOnly')}</strong>
        <div className="subject-topics">{subject.loose_topics.map(topicChip)}</div></div>}
      <form className="subject-add" onSubmit={async (event) => { event.preventDefault(); const name = unit.trim(); if (name && await change(() => backend.addUnit(subject.id, name))) setUnit(''); }}>
        <label className="visually-hidden" htmlFor={`un-${subject.id}`}>{t('subj.unitName')}</label>
        <input id={`un-${subject.id}`} className="field" value={unit} maxLength={80} placeholder={t('subj.unitName')} onChange={(event) => setUnit(event.target.value)} />
        <button className="btn btn-secondary btn-sm" type="submit">{t('subj.addUnit')}</button>
      </form>
      <h3 className="subject-sub">{t('subj.files')}</h3>
      {subject.files.map((f) => (
        <div key={f.id} className="subject-file"><span>{f.name}</span>
          {subjects.length > 1 && (
            <select className="field" aria-label={`${t('subj.moveTo')}: ${f.name}`} value="" onChange={(event) => event.target.value && change(() => backend.moveDocument(f.id, Number(event.target.value)))}>
              <option value="">{t('subj.moveTo')}</option>
              {subjects.filter((s) => s.id !== subject.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>)}
        </div>
      ))}
      <Papers subject={subject} />
      {subject.files.length === 0 && <button className="btn btn-danger-quiet" type="button" onClick={() => change(() => backend.deleteSubject(subject.id))}>{t('subj.delete')}</button>}
    </article>
  );
}

export function SubjectCards({ overview, setOverview }) {
  const { t } = useT();
  const change = useChange(setOverview);
  const [name, setName] = useState('');
  if (!overview) return null;
  return (
    <section className="subjects" aria-labelledby="subjects-title">
      <h2 id="subjects-title" className="section-title">{t('subj.title')}</h2>
      <p className="hint">{t('subj.lead')}</p>
      {overview.subjects.map((s) => <Subject key={s.id} subject={s} subjects={overview.subjects} change={change} />)}
      <form className="subject-add" onSubmit={async (event) => { event.preventDefault(); const value = name.trim(); if (value && await change(() => backend.createSubject(value))) setName(''); }}>
        <label className="visually-hidden" htmlFor="subject-new">{t('subj.newName')}</label>
        <input id="subject-new" className="field" value={name} maxLength={80} placeholder={t('subj.newName')} onChange={(event) => setName(event.target.value)} />
        <button className="btn btn-primary btn-sm" type="submit">{t('subj.new')}</button>
      </form>
    </section>
  );
}
