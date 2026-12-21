// Past lessons: the notes written after each voice call, with its whiteboards and transcript. Continue it, make flashcards, print, delete.
import { useEffect, useState } from 'react';
import { backend, notifier, startMode } from '../../core.js';
import { useT } from '../../hooks.js';
import { USER_ID } from '../../../js/lib/config.js';
import { render } from '../../../js/lib/dom.js';
import { buildLessonPrint } from '../../../js/lib/lesson-print.js';

export function MinutesLeft() {
  const { t } = useT();
  const [left, setLeft] = useState(null);
  useEffect(() => { backend.voiceMinutesLeft().then((r) => setLeft(r.minutes_left)).catch(() => {}); }, []);
  if (left === null) return null;
  return <p className="hint minutes-left" role="status">{left <= 0 ? t('les.minutesNone') : t(left === 1 ? 'les.minutesLeft.one' : 'les.minutesLeft', { n: left })}</p>;
}

function Lesson({ lesson, onGone }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const toggle = async () => {
    setOpen(!open);
    if (!full) { try { setFull(await backend.lesson(lesson.id)); } catch (err) { notifier.error(err); } }
  };
  const print = () => {
    let root = document.getElementById('printPack');
    if (!root) { root = Object.assign(document.createElement('div'), { id: 'printPack', className: 'print-pack' }); document.body.append(root); }
    render(root, buildLessonPrint(full ?? lesson, { points: t('les.points'), hard: t('les.hard'), next: t('les.next'), boards: t('les.boards') }));
    window.print();
  };
  const cards = async () => { try { await backend.makeFlashcards(lesson.topic_id, USER_ID); notifier.success(t('les.cardsMade')); } catch (err) { notifier.error(err); } };
  return (
    <article className="lesson">
      <button className="lesson-head" type="button" aria-expanded={open} onClick={toggle}>
        <strong>{lesson.title}</strong><small>{String(lesson.created_at).slice(0, 10)}</small>
      </button>
      {open && (
        <div className="lesson-body">
          <h4>{t('les.points')}</h4><ul>{lesson.points.map((p) => <li key={p}>{p}</li>)}</ul>
          {lesson.hard.length > 0 && <><h4>{t('les.hard')}</h4><ul>{lesson.hard.map((p) => <li key={p}>{p}</li>)}</ul></>}
          {lesson.next_step && <><h4>{t('les.next')}</h4><p>{lesson.next_step}</p></>}
          {full?.boards.length > 0 && <><h4>{t('les.boards')}</h4><ul>{full.boards.map((b) => <li key={b.id}>{b.title}</li>)}</ul></>}
          {full?.transcript.length > 0 && <details><summary>{t('les.transcript')}</summary>
            {full.transcript.map((line, i) => <p key={i} className="hint"><b>{line.role === 'user' ? t('les.you') : t('les.tutor')}:</b> {line.text}</p>)}</details>}
          <div className="lesson-acts">
            {lesson.topic_id && <button className="btn btn-primary btn-sm" type="button" onClick={() => startMode('learn', lesson.topic_id)}>{t('les.continue')}</button>}
            {lesson.topic_id && <button className="btn btn-secondary btn-sm" type="button" onClick={cards}>{t('les.cards')}</button>}
            <button className="btn btn-secondary btn-sm" type="button" onClick={print}>{t('les.print')}</button>
            {!confirm && <button className="btn btn-danger-quiet btn-sm" type="button" onClick={() => setConfirm(true)}>{t('les.delete')}</button>}
            {confirm && <span role="group"><span>{t('les.confirm')}</span>
              <button className="btn btn-danger btn-sm" type="button" onClick={async () => { await backend.deleteLesson(lesson.id); onGone(); }}>{t('les.delete')}</button></span>}
          </div>
        </div>
      )}
    </article>
  );
}

export function Lessons() {
  const { t } = useT();
  const [items, setItems] = useState(null);
  const load = () => backend.lessons().then((r) => setItems(r.lessons)).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  if (!items) return null;
  return (
    <section className="lessons" aria-labelledby="lessons-title">
      <h2 id="lessons-title" className="section-title">{t('les.title')}</h2>
      {items.length === 0 ? <p className="hint">{t('les.none')}</p> : items.map((l) => <Lesson key={l.id} lesson={l} onGone={load} />)}
    </section>
  );
}
