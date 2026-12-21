// A short guided tour: a spotlight on one part of one screen and a card saying what it is. Skip, Escape, Back, Next.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { showView } from '../core.js';
import { TOUR_STEPS, markTourSeen } from '../../js/lib/first-visit.js';

export function Tour({ onClose }) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState(null);
  const [ready, setReady] = useState(false);
  const card = useRef(null);
  const spot = useRef(null);
  const step = TOUR_STEPS[index];
  const stop = () => { markTourSeen(); showView('today'); scrollTo({ top: 0 }); onClose(); };
  const target = () => document.querySelector(step.target) ?? (step.fallback ? document.querySelector(step.fallback) : null);

  useEffect(() => {
    setReady(false);
    showView(step.view);
    const first = setTimeout(() => target()?.scrollIntoView({ block: 'center' }), 520);   // the screen change finishes first
    const second = setTimeout(() => { setBox(target()?.getBoundingClientRect() ?? null); setReady(true); }, 680);
    const again = () => setBox(target()?.getBoundingClientRect() ?? null);
    addEventListener('resize', again);
    addEventListener('scroll', again, { passive: true });
    return () => { clearTimeout(first); clearTimeout(second); removeEventListener('resize', again); removeEventListener('scroll', again); };
  }, [index]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') stop();
      else if (event.key === 'ArrowRight' && index + 1 < TOUR_STEPS.length) setIndex(index + 1);
      else if (event.key === 'ArrowLeft' && index > 0) setIndex(index - 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [index]);

  useLayoutEffect(() => {
    if (!ready) return;
    const s = spot.current.style, c = card.current.style;
    if (!box || !box.width) { Object.assign(s, { left: '50%', top: '40%', width: '0px', height: '0px' }); Object.assign(c, { top: '30%', left: '50%', transform: 'translateX(-50%)' }); return; }
    Object.assign(s, { left: `${box.left - 10}px`, top: `${box.top - 10}px`, width: `${box.width + 20}px`, height: `${box.height + 20}px` });
    const below = box.bottom + 206 < innerHeight;
    Object.assign(c, { transform: 'none', top: `${below ? box.bottom + 16 : Math.max(12, box.top - 16 - card.current.offsetHeight)}px`, left: `${Math.min(Math.max(12, box.left), innerWidth - card.current.offsetWidth - 12)}px` });
    card.current.querySelector('#tourNext')?.focus({ preventScroll: true });
  }, [box, ready, index]);

  return (
    <div className="tour-layer">
      <div className="tour-spot" ref={spot} />
      <div className="tour-card" role="dialog" aria-label="Guided tour" aria-live="polite" ref={card} hidden={!ready}>
        <span className="mono">{`Step ${index + 1} of ${TOUR_STEPS.length}`}</span><h3 className="serif-sm">{step.title}</h3><p>{step.text}</p>
        <div className="tour-acts">
          <button className="linkbtn" type="button" onClick={stop}>Skip</button>
          {index > 0 && <button className="btn btn-secondary btn-sm" type="button" onClick={() => setIndex(index - 1)}>Back</button>}
          <button className="btn btn-primary btn-sm" type="button" id="tourNext" onClick={() => (index + 1 < TOUR_STEPS.length ? setIndex(index + 1) : stop())}>{index + 1 < TOUR_STEPS.length ? 'Next →' : 'Done'}</button>
        </div>
      </div>
    </div>
  );
}
