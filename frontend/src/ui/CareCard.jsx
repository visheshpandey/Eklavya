// Shown when a student says they want to hurt themselves: the helplines first, nothing else to do.
import { useEffect, useRef, useState } from 'react';
import { useT } from '../hooks.js';

export function CareBody({ card }) {
  return (
    <div className="care-card" role="alert">
      <p>{card.message}</p>
      <ul>{card.helplines.map((h) => <li key={h.number}><a className="btn btn-primary" href={`tel:${h.number}`}>{`${h.name} · ${h.number}`}</a></li>)}</ul>
    </div>
  );
}

/** The same card over a voice call. */
export function CareDialog() {
  const { t } = useT();
  const dialog = useRef(null);
  const [card, setCard] = useState(null);
  useEffect(() => {
    const show = (event) => setCard(event.detail);
    document.addEventListener('eklavya:care', show);
    return () => document.removeEventListener('eklavya:care', show);
  }, []);
  useEffect(() => { if (card && !dialog.current.open) dialog.current.showModal(); }, [card]);
  return (
    <dialog className="written-dialog" ref={dialog} onClose={() => setCard(null)}>
      {card && <div className="wr-body"><CareBody card={card} /><button className="btn btn-quiet" type="button" onClick={() => dialog.current.close()}>{t('wr.close')}</button></div>}
    </dialog>
  );
}
