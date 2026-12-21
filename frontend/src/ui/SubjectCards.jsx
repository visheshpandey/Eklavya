// Subjects: one card per subject with its exam date, "ready" estimate, units and files; a "New subject" form; a subject picker for uploads.
import { useState } from 'react';
import { backend, notes, notifier } from '../core.js';
import { useT } from '../hooks.js';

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
