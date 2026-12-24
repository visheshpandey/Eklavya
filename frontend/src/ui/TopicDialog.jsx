// A dialog about one topic that any screen can open with a custom event.
import { useEffect, useRef, useState } from 'react';
import { useT } from '../hooks.js';

export function TopicDialog({ event, title, children }) {
  const { t } = useT();
  const dialog = useRef(null);
  const [target, setTarget] = useState(null);   // {topicId}
  useEffect(() => {
    const open = (e) => setTarget({ ...e.detail });
    document.addEventListener(event, open);
    return () => document.removeEventListener(event, open);
  }, [event]);
  useEffect(() => { if (target && !dialog.current.open) dialog.current.showModal(); if (!target && dialog.current.open) dialog.current.close(); }, [target]);
  return (
    <dialog className="written-dialog" aria-label={title} ref={dialog} onClose={() => setTarget(null)}>
      {target && (
        <div className="wr-body">
          <h2>{title}</h2>
          {children(target.topicId, () => setTarget(null))}
          <button className="btn btn-quiet" type="button" onClick={() => setTarget(null)}>{t('wr.close')}</button>
        </div>
      )}
    </dialog>
  );
}
