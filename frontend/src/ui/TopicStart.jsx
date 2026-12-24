// No notes? Type a topic. Eklavya teaches it from what it knows. The examples fit the student's field.
import { useEffect, useState } from 'react';
import { backend, notes } from '../core.js';
import { useT } from '../hooks.js';
import { exampleTopics } from '../../js/lib/fields.js';

/** The student's field, '' until known. */
export function useField() {
  const [field, setField] = useState('');
  useEffect(() => { let on = true; backend.profile().then((p) => { if (on) setField(p.field_used ?? ''); }).catch(() => {}); return () => { on = false; }; }, []);
  return field;
}

export function TopicStart({ subjectId, onAdded }) {
  const { t } = useT();
  const field = useField();
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (name) => {
    if (name.trim().length < 3 || busy) return;
    setBusy(true);
    const added = await notes.pasteText(name.trim(), subjectId);
    setBusy(false);
    if (added !== false) { setTopic(''); onAdded?.(); }
  };
  return (
    <form className="topic-start" onSubmit={(e) => { e.preventDefault(); add(topic); }}>
      <label htmlFor="topic-start"><b>{t('start.title')}</b></label>
      <div className="topic-start-row">
        <input id="topic-start" className="field" maxLength={200} placeholder={t('start.placeholder')} value={topic} disabled={busy} onChange={(e) => setTopic(e.target.value)} />
        <button className="btn btn-primary" type="submit" disabled={busy || topic.trim().length < 3}>{busy ? t('start.making') : t('start.go')}</button>
      </div>
      <div className="chips">{exampleTopics(field).map((name) => <button key={name} type="button" disabled={busy} onClick={() => add(name)}>{name}</button>)}</div>
    </form>
  );
}
