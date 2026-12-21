// The animations of the React app. The 3D scenes (js/motion) draw into a host element React leaves empty, so
// nothing here rewrites text or moves nodes that React owns. Every effect is an extra: without WebGL, in Lite mode or with
// "reduce motion" the page simply stays as drawn.
import { useEffect, useRef } from 'react';
import { store } from './core.js';
import { canScene, mountGraph, mountHeroScene, mountOnScreen } from '../js/motion/index.js';
import { PALETTE, loadScript } from '../js/motion/env.js';
import { selectCelebration } from '../js/state/selectors.js';

/** A host element for a scene; `create(element)` resolves to the scene. Returns { ref, scene() }. */
function useScene(create, apply = () => {}, enabled = true, deps = []) {
  const ref = useRef(null);
  const scene = useRef(() => null);
  useEffect(() => {
    if (!enabled || !ref.current || !canScene()) return undefined;
    // each visit gets a fresh box, so leaving the screen simply throws the scene's box away
    const box = Object.assign(document.createElement('div'), { className: 'scene-box' });
    box.style.cssText = 'width:100%;height:100%;min-height:inherit';
    ref.current.append(box);
    scene.current = mountOnScreen(box, create, apply, { wait: 600 }).scene;
    return () => { box.remove(); };
  }, [enabled, ...deps]);
  return { ref, scene: () => scene.current() };
}

/** The 3D book on the Today desk. */
export function useHeroBook(info) {
  const desk = useRef(null);
  const scene = useRef(null);
  useEffect(() => {
    scene.current = mountHeroScene(desk.current, info);
    return () => scene.current.dispose();
  }, []);
  useEffect(() => { scene.current?.update(info); }, [info.topic, info.mastery, info.open, info.streak]);
  return desk;
}

/** The 3D concept map above the drawn one on Progress. */
export function useGraph3d(map, selected, onPick) {
  const host = useRef(null);
  const graph = useRef(null);
  useEffect(() => { graph.current = mountGraph(host.current, onPick); }, []);
  useEffect(() => { graph.current?.update(map); }, [map]);
  useEffect(() => { if (selected != null) graph.current?.focus(selected); }, [selected]);
  return host;
}

/** The Leitner boxes in 3D, told about ratings through the "eklavya:cards" events the review already sends. */
export function useShelf() {
  const { ref, scene } = useScene(async (element) => (await import('../js/motion/cards-3d.js')).createBoxes(element), (made) => made.setCounts(globalThis.eklavyaBoxes ?? [0, 0, 0, 0, 0, 0]));
  useEffect(() => {
    const onCards = (event) => {
      const { type, boxes, to } = event.detail;
      if (type === 'counts') scene()?.setCounts(boxes);
      if (type === 'rate' && scene()) flyToBox(to, event.detail.value, scene());
    };
    document.addEventListener('eklavya:cards', onCards);
    return () => document.removeEventListener('eklavya:cards', onCards);
  }, []);
  return ref;
}

/** A rated card flies into its box along a curved path; the box gives, and a Got it sparkles. */
function flyToBox(to, value, scene) {
  const stage = document.querySelector('#fcReview .fcstage');
  const shelf = document.getElementById('fcShelf')?.getBoundingClientRect();
  const { gsap, MotionPathPlugin } = globalThis;
  if (!stage || !shelf || !gsap || !MotionPathPlugin) { scene.land(to); return; }
  gsap.registerPlugin(MotionPathPlugin);
  const from = stage.getBoundingClientRect();
  const start = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
  const end = { x: shelf.left + shelf.width * scene.xFraction(to), y: shelf.top + shelf.height * 0.62 };
  const ghost = Object.assign(document.createElement('div'), { className: 'fc-ghost' });
  Object.assign(ghost.style, { left: `${start.x}px`, top: `${start.y}px` });
  document.body.append(ghost);
  const dx = end.x - start.x, dy = end.y - start.y;
  gsap.to(ghost, { duration: 0.85, ease: 'power2.inOut', scale: 0.4, rotation: value === 'again' ? -200 : 200,
    motionPath: { path: [{ x: dx * 0.35, y: -Math.min(140, Math.abs(dy) * 0.6) - 40 }, { x: dx, y: dy }], curviness: 1.5 },
    onComplete: () => {
      ghost.remove();
      scene.land(to);
      if (value === 'known') document.dispatchEvent(new CustomEvent('eklavya:celebrate', { detail: { small: true, x: end.x / innerWidth, y: end.y / innerHeight } }));
    } });
}

/** Study group members orbiting the shared book. */
export function useGroupOrbit(members) {
  const key = members.map((m) => `${m.name}:${m.rank}`).join(',');
  return useScene(async (element) => {
    const made = (await import('../js/motion/group-orbit.js')).createGroupOrbit(element, members);
    element.parentElement?.classList.add('has-canvas');   // the animated 2D picture fades out
    return made;
  }, () => {}, members.length > 0, [key]).ref;
}

/** Throw a flipped flashcard: right = Got it, left = Again, up = Hard. A drag is not a click. */
export function useSwipe() {
  const ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    let drag = null, suppress = false;
    const down = (event) => {
      const card = event.target.closest('.card3');
      if (!card || event.button > 0) return;
      drag = { wrap: card.closest('.flip'), x: event.clientX, y: event.clientY, dx: 0, dy: 0, moved: false, choice: '' };
    };
    const move = (event) => {
      if (!drag) return;
      drag.dx = event.clientX - drag.x; drag.dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(drag.dx, drag.dy) > 8) drag.moved = true;
      if (!drag.moved) return;
      drag.wrap.style.transform = `translate(${drag.dx}px, ${drag.dy}px) rotate(${drag.dx * 0.05}deg)`;
      drag.choice = drag.dy < -70 && Math.abs(drag.dy) > Math.abs(drag.dx) ? 'hard' : drag.dx > 70 ? 'known' : drag.dx < -70 ? 'again' : '';
    };
    const up = () => {
      if (!drag) return;
      const { wrap, moved, choice } = drag;
      drag = null;
      if (!moved) return;
      suppress = true;
      wrap.style.transition = 'transform .35s';
      wrap.style.transform = '';
      setTimeout(() => { wrap.style.transition = ''; }, 400);
      if (choice && root.querySelector('.card3.flipped')) root.querySelector(`[data-rate="${choice}"]:not(:disabled)`)?.click();
    };
    const click = (event) => { if (suppress) { suppress = false; event.stopPropagation(); event.preventDefault(); } };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('click', click, true);
    return () => { root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', up); root.removeEventListener('click', click, true); };
  }, []);
  return ref;
}

/** Confetti for a real win: a streak, a debate won, mastery up, a finished deck. */
export function useConfetti() {
  useEffect(() => {
    if (!canScene()) return undefined;
    let canvas = null, burst = null;
    const fire = async (event) => {
      const detail = event?.detail ?? {};
      try { await loadScript('vendor/confetti.browser.js'); } catch { return; }
      if (!canvas) {
        canvas = Object.assign(document.createElement('canvas'), { className: 'confetti-layer' });
        canvas.setAttribute('aria-hidden', 'true');
        document.body.append(canvas);
        burst = globalThis.confetti.create(canvas, { resize: true, useWorker: false });
      }
      const area = document.getElementById('main').getBoundingClientRect();
      Object.assign(canvas.style, { left: `${area.left}px`, top: '0px', width: `${area.width}px`, height: `${innerHeight}px` });
      const near = detail.near && document.querySelector(detail.near)?.getBoundingClientRect();
      const point = near ? { x: near.left + near.width / 2, y: near.top + near.height / 3 } : detail.small ? { x: detail.x * innerWidth, y: detail.y * innerHeight } : null;
      const origin = point ? { x: Math.min(0.95, Math.max(0.05, (point.x - area.left) / area.width)), y: Math.min(0.85, point.y / innerHeight) } : { x: 0.5, y: 0.55 };
      burst({ particleCount: detail.small ? 16 : 45, spread: 65, startVelocity: 28, scalar: 0.7, ticks: 90, disableForReducedMotion: true, colors: [PALETTE.gold, PALETTE.green, PALETTE.greenSoft, PALETTE.terracotta], origin });
    };
    let first = true;
    const off = store.select(selectCelebration, (value) => { if (!first && value) fire(); first = false; });
    document.addEventListener('eklavya:celebrate', fire);
    return () => { off(); document.removeEventListener('eklavya:celebrate', fire); canvas?.remove(); };
  }, []);
}
