// Night before the exam: how many hours you have -> an hour-by-hour plan; one-page revision sheets per subject, printable and kept for offline.
// Open it from anywhere with openCram().
import { useEffect, useRef, useState } from 'react';
import { backend, notifier } from '../core.js';
import { useT } from '../hooks.js';
import { byHour, offsetClock, parseHours } from '../../js/lib/cram-view.js';
import { isOfflineError, savedSheets, saveSheets } from '../../js/lib/offline.js';
import { buildSheets } from '../../js/lib/study-pack.js';
import { render } from '../../js/lib/dom.js';

export const openCram = () => document.dispatchEvent(new CustomEvent('eklavya:cram'));

function Plan({ plan }) {
  const { t } = useT();
  return (
    <div className="cram-plan">
      <p className="hint">{t('cram.covered', { covered: plan.topics_covered, total: plan.topics_total })}</p>
      {byHour(plan.blocks).map((h) => (
        <section key={h.hour} className="cram-hour"><h3>{t('cram.hour', { n: h.hour })}</h3>
          <ol>{h.blocks.map((b) => (
            <li key={b.start} className={`cram-block is-${b.kind}`}>
              <span className="cram-time">{`${offsetClock(b.start)}–${offsetClock(b.end)}`}</span>
              <span>{b.kind === 'break' ? t('cram.break') : b.topic}</span>
              {b.kind === 'study' && b.asked > 0 && <small>{t('cram.asked', { n: b.asked })}</small>}
              <small>{t('cram.minutes', { n: b.end - b.start })}</small>
            </li>))}
          </ol>
        </section>
      ))}
      {plan.skip.length > 0 && <section><h3>{t('cram.skip')}</h3><ul>{plan.skip.map((s) => <li key={s.topic_id}>{s.topic}</li>)}</ul></section>}
    </div>
  );
}

function Sheets({ subject }) {
  const { t } = useT();
  const [data, setData] = useState(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const get = async () => {
    setBusy(true);
    try { const made = await backend.revisionSheets(subject.id); saveSheets(subject.id, made); setData(made); setOffline(false); }
    catch (err) {
      const kept = isOfflineError(err) ? savedSheets(subject.id) : null;
      if (kept) { setData(kept); setOffline(true); } else notifier.error(err);
    } finally { setBusy(false); }
  };
  const print = () => {
    let root = document.getElementById('printPack');
    if (!root) { root = Object.assign(document.createElement('div'), { id: 'printPack', className: 'print-pack' }); document.body.append(root); }
    render(root, buildSheets({ subject: data.subject, sheets: data.sheets, words: { title: t('cram.sheets'), definitions: t('cram.definitions'), formulas: t('cram.formulas'),
      mustKnow: t('cram.mustKnow'), askedQs: t('cram.askedQs'), mistakes: t('cram.mistakes') } }));
    window.print();
  };
  return (
    <div className="cram-sheets">
      <button className="btn btn-secondary btn-sm" type="button" disabled={busy} onClick={get}>{`${t('cram.getSheets')}: ${subject.name}`}</button>
      {offline && <p className="hint" role="status">{t('cram.offline')}</p>}
      {data && data.sheets.length === 0 && <p className="hint">{t('cram.noSheets')}</p>}
      {data?.sheets.map((s) => (
        <article key={s.unit_id ?? 'rest'} className="cram-sheet"><h3>{s.title}</h3>
          {s.definitions.length > 0 && <><h4>{t('cram.definitions')}</h4><dl>{s.definitions.map((d) => <div key={d.term}><dt>{d.term}</dt><dd>{d.meaning}</dd></div>)}</dl></>}
          {s.formulas.length > 0 && <><h4>{t('cram.formulas')}</h4><ul>{s.formulas.map((f) => <li key={f}>{f}</li>)}</ul></>}
          {s.must_know.length > 0 && <><h4>{t('cram.mustKnow')}</h4><ul>{s.must_know.map((m) => <li key={m}>{m}</li>)}</ul></>}
          {s.asked.length > 0 && <><h4>{t('cram.askedQs')}</h4><ul>{s.asked.map((q) => <li key={q.question}>{`${q.question} (${q.marks})`}</li>)}</ul></>}
          {s.mistakes.length > 0 && <><h4>{t('cram.mistakes')}</h4><ul>{s.mistakes.map((m) => <li key={m.text}><strong>{`${m.topic}: `}</strong>{m.text}</li>)}</ul></>}
        </article>))}
      {data?.sheets.length > 0 && <button className="btn btn-quiet btn-sm" type="button" onClick={print}>{t('cram.print')}</button>}
    </div>
  );
}

export function CramDialog() {
  const { t } = useT();
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState('3');
  const [subjectId, setSubjectId] = useState('');
  const [subjects, setSubjects] = useState([]);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const show = () => { setOpen(true); setPlan(null); backend.subjects().then((o) => setSubjects(o.subjects)).catch(() => {}); };
    document.addEventListener('eklavya:cram', show);
    return () => document.removeEventListener('eklavya:cram', show);
  }, []);
  useEffect(() => { if (open && !dialog.current.open) dialog.current.showModal(); if (!open && dialog.current.open) dialog.current.close(); }, [open]);
  const valid = parseHours(hours);
  const make = async (event) => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    try { setPlan(await backend.cramPlan(valid, subjectId ? Number(subjectId) : null)); } catch (err) { notifier.error(err); } finally { setBusy(false); }
  };
  return (
    <dialog className="written-dialog" aria-labelledby="cram-title" ref={dialog} onClose={() => setOpen(false)}>
      {open && (
        <div className="wr-body">
          <h2 id="cram-title">{t('cram.title')}</h2>
          <form className="subject-add" onSubmit={make}>
            <label htmlFor="cram-hours">{t('cram.hours')}</label>
            <input id="cram-hours" className="field" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} aria-invalid={!valid} />
            {subjects.length > 1 && <><label htmlFor="cram-subject">{t('cram.subject')}</label>
              <select id="cram-subject" className="field" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                <option value="">{t('cram.all')}</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></>}
            <button className="btn btn-primary" type="submit" disabled={busy || !valid}>{t('cram.make')}</button>
          </form>
          {plan && <Plan plan={plan} />}
          <h3>{t('cram.sheets')}</h3>
          {subjects.map((s) => <Sheets key={s.id} subject={s} />)}
          <button className="btn btn-quiet" type="button" onClick={() => setOpen(false)}>{t('wr.close')}</button>
        </div>
      )}
    </dialog>
  );
}
