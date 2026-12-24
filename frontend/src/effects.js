// The 2D decoration layer: scroll reveals, number count-ups, bars and rings filling, hover tilt, the sliding tab marker, the streak
// flame, the drawn route tick and a few small fly animations. GSAP does the moving. It only decorates what React already drew: it adds
// styles and its own extra nodes, and where it animates text it writes into React's own text node and stops as soon as React writes
// there, so a new value is never lost. Skipped entirely for "reduce motion" and Lite mode.
import { useEffect } from 'react';
import { store } from './core.js';
import { selectToday, selectView } from '../js/state/selectors.js';
import { afterLoad, finePointer, isLite, loadScript, reducedMotion } from '../js/motion/env.js';
import { canScene, mountOnScreen } from '../js/motion/index.js';
import { CHECK, DOWNLOAD, FLAME } from '../js/motion/lottie-data.js';
import { countUp } from '../js/lib/count-up.js';

const REVEAL = '.hero, .section, .card, .stat, .sub, .rstep, .plan-group, .map-frame, .doc, .badge, .lb-row, .group-card, .block, .topic-row';
const COUNT = '.stat strong, .streakcard strong > span, .sub .row strong, .mring-num';
const BARS = '.bar > i, .meter > span';
const TILT = '.card, .stat, .sub, .mode';
const NO_TILT = 'textarea, input, select, .card3, .call, dialog';
const SEEN_STREAK = 'eklavya.streak.seen';

const textOf = (node) => (node.childNodes.length === 1 && node.firstChild.nodeType === 3 ? node.firstChild : null);
const celebrate = (near) => document.dispatchEvent(new CustomEvent('eklavya:celebrate', { detail: { near } }));

/** Starts every effect and returns a function that removes them again. */
function start() {
  const { gsap, ScrollTrigger, lottie } = globalThis;
  gsap.registerPlugin(ScrollTrigger, globalThis.MotionPathPlugin);
  const app = document.getElementById('app');
  document.documentElement.dataset.motion = 'on';
  const off = [];
  const listen = (target, type, handler, options) => { target.addEventListener(type, handler, options); off.push(() => target.removeEventListener(type, handler, options)); };

  const seen = new Set();   // things already animated once: a re-draw with the same content must not play again
  const once = (key) => (seen.has(key) ? false : (seen.add(key), true));
  const done = new WeakSet();   // nodes already looked at, per effect
  const marked = new WeakMap();
  const first = (node, effect) => {
    let effects = marked.get(node);
    if (!effects) marked.set(node, (effects = new Set()));
    return effects.has(effect) ? false : (effects.add(effect), true);
  };
  let booting = true;   // what is already on screen at the start is left alone (hiding it now would only make it flash)
  const shown = (node) => node.isConnected && node.getClientRects().length > 0 && !(booting && node.getBoundingClientRect().top < innerHeight);
  const keyOf = (node, tag) => `${tag}|${node.className.baseVal ?? node.className}|${(node.textContent || '').trim().slice(0, 40)}|${[...node.parentElement.children].indexOf(node)}`;
  const onSeen = (trigger, run) => ScrollTrigger.create({ trigger, start: 'top 96%', once: true, onEnter: run });

  function reveal() {
    const fresh = [...app.querySelectorAll(REVEAL)].filter((node) => !done.has(node) && shown(node) && node.getBoundingClientRect().height > 0);
    const play = fresh.filter((node) => { done.add(node); return once(keyOf(node, 'rv')); });
    if (!play.length) return;
    gsap.set(play, { opacity: 0, y: 16 });
    ScrollTrigger.batch(play, { start: 'top 94%', once: true,
      onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: 0.55, ease: 'power2.out', stagger: 0.06, overwrite: 'auto', clearProps: 'opacity,transform' }) });
  }

  function counts() {
    for (const node of app.querySelectorAll(COUNT)) {
      const text = textOf(node);
      if (!text || !shown(node) || !first(node, 'count')) continue;
      const full = text.nodeValue;
      const match = /\d+/.exec(full);
      if (!match || !once(keyOf(node, 'cu'))) continue;
      const target = Number(match[0]);
      if (!target || target > 100000) continue;
      const width = match[0].startsWith('0') ? match[0].length : 0;
      const format = (value) => `${full.slice(0, match.index)}${String(Math.round(value)).padStart(width, '0')}${full.slice(match.index + match[0].length)}`;
      let written = (text.nodeValue = format(0));
      onSeen(node, () => {
        countUp({ from: 0, to: target, ms: 1100, onUpdate: (value, stop) => {
          if (text.nodeValue !== written) { stop(); written = null; return; }   // React wrote a new value: leave it
          written = text.nodeValue = value === target ? full : format(value);
        } });
      });
    }
  }

  function bars() {
    for (const node of app.querySelectorAll(BARS)) {
      if (!node.style.width || !shown(node) || !first(node, 'bar')) continue;
      if (!once(`bar|${node.parentElement.parentElement?.textContent.slice(0, 40)}|${node.style.width}`)) continue;
      const width = node.style.width;
      node.style.width = '0%';
      onSeen(node.parentElement, () => gsap.to(node, { width, duration: 0.9, ease: 'power3.out' }));
    }
  }

  function rings() {
    for (const circle of app.querySelectorAll('.mring .fg')) {
      const target = parseFloat(circle.style.strokeDashoffset);
      if (Number.isNaN(target) || !shown(circle) || !first(circle, 'ring') || !once(`ring|${target}`)) continue;
      circle.style.strokeDashoffset = String(parseFloat(circle.style.strokeDasharray));
      const emptied = circle.style.strokeDashoffset;
      onSeen(circle, () => { if (circle.style.strokeDashoffset === emptied) gsap.to(circle.style, { strokeDashoffset: target, duration: 1.4, ease: 'power3.out' }); });   // else React wrote a new value: leave it
    }
  }

  // the checkmark that draws itself when a route step is ticked, and confetti when the last one is
  let routeDone = null;
  function route() {
    for (const mark of app.querySelectorAll('.rstep.done .mk')) {
      const text = textOf(mark);
      if (mark.querySelector('svg') || !text) continue;
      text.nodeValue = '';
      mark.setAttribute('aria-label', 'done');
      lottie.loadAnimation({ container: mark, renderer: 'svg', loop: false, autoplay: true, animationData: CHECK });
    }
    const total = app.querySelectorAll('#route .rstep').length;
    const now = app.querySelectorAll('#route .rstep.done').length;
    if (total && routeDone !== null && now === total && routeDone < total) celebrate('#route');
    if (total) routeDone = now;
  }

  // the empty deck gets a floating stack of cards
  function stacks() {
    for (const empty of app.querySelectorAll('#fcReview .card3-empty')) {
      if (!canScene() || !first(empty, 'stack')) continue;
      const host = Object.assign(document.createElement('div'), { className: 'stack3d' });
      empty.prepend(host);
      mountOnScreen(host, async (element) => (await import('../js/motion/cards-3d.js')).createStack(element));
    }
  }

  // ask: pages fan out while it searches, the answer arrives word by word, the cited words are underlined
  function ask() {
    for (const wait of app.querySelectorAll('#panel-ask .ask-wait')) {
      if (!first(wait, 'fan')) continue;
      const fan = Object.assign(document.createElement('span'), { className: 'fan' });
      fan.setAttribute('aria-hidden', 'true');
      fan.append(...Array.from({ length: 5 }, () => document.createElement('i')));
      wait.prepend(fan);
      gsap.set(fan.children, { transformOrigin: '50% 100%' });
      gsap.to(fan.children, { rotation: (i) => (i - 2) * 17, duration: 0.9, ease: 'back.out(1.6)', stagger: 0.05, repeat: -1, yoyo: true, repeatDelay: 0.2 });
    }
    for (const block of app.querySelectorAll('#panel-ask .answer > .md')) {   // lib/markdown.js owns these nodes, not React
      if (!block.textContent || !first(block, 'words') || !once(`words|${block.textContent}`)) continue;
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.frac, mark') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      const words = [];
      for (const node of texts) {
        node.replaceWith(...node.textContent.split(/(\s+)/).map((word) => {
          if (!word.trim()) return document.createTextNode(word);
          const span = Object.assign(document.createElement('span'), { textContent: word });
          words.push(span);
          return span;
        }));
      }
      gsap.fromTo(words, { opacity: 0 }, { opacity: 1, duration: 0.18, stagger: 0.03, ease: 'none' });
    }
    for (const mark of app.querySelectorAll('#panel-ask .passage mark')) {
      if (!first(mark, 'underline')) continue;
      ScrollTrigger.create({ trigger: mark, start: 'top 92%', once: true, onEnter: () => mark.classList.add('uline') });
    }
  }

  // my notes: a dropped page flies into the 3D book, then the topics pop in
  let popUntil = 0, playing = false;
  async function uploadFx() {
    popUntil = Date.now() + 25000;
    const drop = document.getElementById('drop');
    if (!drop || playing || !canScene()) return;
    playing = true;
    const host = Object.assign(document.createElement('div'), { className: 'dropfx' });
    drop.append(host);
    try {
      const fx = (await import('../js/motion/notes-fx.js')).createUploadFx(host);
      fx.play();
      setTimeout(() => { fx.dispose(); host.remove(); playing = false; }, 2600);
    } catch { host.remove(); playing = false; }
  }
  listen(document, 'change', (event) => { if (event.target.id === 'file') uploadFx(); }, true);
  listen(document, 'drop', (event) => { if (event.target.closest?.('#drop')) uploadFx(); }, true);
  function pops() {
    if (Date.now() > popUntil) return;
    const fresh = [...app.querySelectorAll('#panel-library .topic-row')].filter((row) => first(row, 'pop'));
    if (fresh.length) gsap.fromTo(fresh, { scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2.2)', stagger: 0.045, clearProps: 'transform,opacity' });
  }

  // a new screen slides in; new messages rise into the conversation; the quote types itself the first time it is seen
  function entrances() {
    for (const panel of app.querySelectorAll('.panel')) {
      if (first(panel, 'panel') && !booting) gsap.fromTo(panel, { autoAlpha: 0, x: 12 }, { autoAlpha: 1, x: 0, duration: 0.32, ease: 'power2.out', clearProps: 'transform,opacity,visibility' });
    }
    for (const chat of app.querySelectorAll('#chat')) {
      const settled = first(chat, 'chat');
      for (const message of chat.querySelectorAll('.msg:not(.typing)')) {
        if (first(message, 'msg') && !settled) gsap.from(message, { y: 14, opacity: 0, duration: 0.35, ease: 'power2.out', clearProps: 'all' });
      }
    }
    const quote = app.querySelector('#quote');
    const text = quote && textOf(quote);
    if (text && first(quote, 'quote') && once('quote')) {
      ScrollTrigger.create({ trigger: quote, start: 'top 92%', once: true, onEnter: () => {
        const full = text.nodeValue;
        let written = full;
        quote.setAttribute('aria-label', full);
        countUp({ from: 0, to: full.length, ms: Math.min(2200, full.length * 30), onUpdate: (n, stop) => {
          if (text.nodeValue !== written) { stop(); return; }
          written = text.nodeValue = n >= full.length ? full : full.slice(0, Math.round(n));
          if (n >= full.length) quote.removeAttribute('aria-label');
        } });
      } });
    }
  }

  // the sidebar: the active mark slides between tabs, and the streak flame grows with the streak
  const tablist = app.querySelector('#tabs [role="tablist"]');
  const pip = Object.assign(document.createElement('span'), { className: 'rail-pip' });
  pip.setAttribute('aria-hidden', 'true');
  const placePip = (animate) => {
    const active = tablist?.querySelector('[aria-selected="true"]');
    if (!active) return;
    const to = { y: active.offsetTop + 8, height: active.offsetHeight - 16 };
    if (animate) gsap.to(pip, { ...to, duration: 0.35, ease: 'power3.out' }); else gsap.set(pip, to);
  };
  if (tablist) { tablist.style.position = 'relative'; tablist.prepend(pip); placePip(false); off.push(() => pip.remove()); }
  off.push(store.select(selectView, () => { requestAnimationFrame(() => { placePip(true); ScrollTrigger.refresh(); }); }));
  listen(window, 'resize', () => placePip(false));

  const flame = Object.assign(document.createElement('span'), { className: 'flame' });
  flame.setAttribute('aria-hidden', 'true');
  app.querySelector('.streakcard')?.append(flame);
  const flameAnimation = lottie.loadAnimation({ container: flame, renderer: 'svg', loop: true, autoplay: true, animationData: FLAME });
  flameAnimation.setSubframe(false);
  off.push(() => { flameAnimation.destroy(); flame.remove(); });
  const readSeen = () => { try { return localStorage.getItem(SEEN_STREAK); } catch { return null; } };
  off.push(store.select(selectToday, (today) => {
    if (!today) return;
    const streak = today.streak ?? 0;
    flame.classList.toggle('is-out', streak === 0);
    flameAnimation[streak ? 'play' : 'pause']();
    gsap.to(flame, { scale: 0.55 + 0.45 * Math.min(streak, 21) / 21, duration: 0.8, ease: 'back.out(2)', transformOrigin: '50% 100%' });
    const before = readSeen();
    if (before !== null && streak > Number(before)) celebrate('.streakcard');   // a new streak day, not the first visit
    try { localStorage.setItem(SEEN_STREAK, String(streak)); } catch { /* private window: no celebration next time */ }
  }));

  // clicks: the study pack's download bubble, a mode card growing into the session, a removed document sliding away
  listen(document, 'click', (event) => {
    const pack = event.target.closest?.('#btnPack');
    if (pack) {
      const bubble = Object.assign(document.createElement('span'), { className: 'dl-bubble' });
      bubble.setAttribute('aria-hidden', 'true');
      const box = pack.getBoundingClientRect();
      Object.assign(bubble.style, { left: `${box.left + box.width / 2}px`, top: `${box.top - 8}px` });
      document.body.append(bubble);
      const animation = lottie.loadAnimation({ container: bubble, renderer: 'svg', loop: false, autoplay: true, animationData: DOWNLOAD });
      gsap.fromTo(bubble, { y: 6, opacity: 0, scale: 0.8 }, { y: -10, opacity: 1, scale: 1, duration: 0.3, ease: 'back.out(2)' });
      gsap.to(bubble, { opacity: 0, delay: 1.5, duration: 0.3, onComplete: () => { animation.destroy(); bubble.remove(); } });
    }
    const mode = event.target.closest?.('.mode');
    if (mode) {
      const from = mode.getBoundingClientRect();
      const ghost = Object.assign(document.createElement('div'), { className: 'flip-ghost' });
      Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
      document.body.append(ghost);
      setTimeout(() => {   // by now the session has started and the stage is on screen
        const to = document.querySelector('.stage')?.getBoundingClientRect();
        if (!to?.width) { ghost.remove(); return; }
        gsap.to(ghost, { left: to.left, top: to.top, width: to.width, height: to.height, duration: 0.45, ease: 'power3.inOut',
          onComplete: () => gsap.to(ghost, { opacity: 0, duration: 0.3, onComplete: () => ghost.remove() }) });
      }, 140);
    }
    const doc = event.target.closest?.('.doc-confirm .btn-danger')?.closest('.doc');
    if (doc) {
      gsap.to(doc, { opacity: 0, x: -24, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, duration: 0.45, ease: 'power2.in', overflow: 'hidden',
        onComplete: () => setTimeout(() => { if (doc.isConnected) gsap.set(doc, { clearProps: 'all' }); }, 3500) });   // it comes back if the removal failed
    }
  }, true);

  // hover lift and a gentle tilt toward the pointer (at most 6 degrees), only with a mouse
  if (finePointer()) {
    let current = null, pending = null;
    const rest = (node) => gsap.to(node, { rotationX: 0, rotationY: 0, y: 0, duration: 0.5, ease: 'power3.out', overwrite: 'auto' });
    const tilt = (event) => {
      const node = event.target.closest?.(TILT);
      const next = node && !node.closest(NO_TILT) && !node.querySelector(NO_TILT) ? node : null;
      if (current && current !== next) rest(current);
      current = next;
      if (!next) return;
      const box = next.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width - 0.5, y = (event.clientY - box.top) / box.height - 0.5;
      gsap.to(next, { rotationX: -y * 12, rotationY: x * 12, y: -4, transformPerspective: 900, duration: 0.35, ease: 'power2.out', overwrite: 'auto' });
    };
    listen(document, 'pointermove', (event) => {   // at most one tilt update per frame, however fast the mouse reports
      if (!pending) requestAnimationFrame(() => { const latest = pending; pending = null; tilt(latest); });
      pending = event;
    }, { passive: true });
    listen(document, 'pointerleave', () => { if (current) { rest(current); current = null; } });
  }

  // the study room's waveform swells with the live voice level during a session (at rest the CSS animation moves it)
  let level = 0, driving = false;
  const wave = () => {
    const bars_ = app.querySelectorAll('.wave i');
    const live = bars_.length > 0 && !document.hidden && app.getAttribute('data-live') === 'on';
    if (live !== driving) {
      driving = live;
      document.documentElement.classList.toggle('wave-gsap', live);
      if (!live) { level = 0; bars_.forEach((bar) => { bar.style.transform = ''; }); }
    }
    if (!live) return;
    level += ((globalThis.eklavyaLevel ?? 0) - level) * 0.2;
    const time = gsap.ticker.time;
    bars_.forEach((bar, i) => { bar.style.transform = `scaleY(${((0.55 + 0.35 * Math.sin(time * (1.3 + (i % 4) * 0.35) + i * 0.9)) * (0.7 + level * 2.2)).toFixed(3)})`; });
  };
  gsap.ticker.add(wave);
  off.push(() => { gsap.ticker.remove(wave); document.documentElement.classList.remove('wave-gsap'); });

  // one pass over what is on screen now, and again whenever React draws something new
  const pass = () => { reveal(); counts(); bars(); rings(); route(); stacks(); pops(); ask(); entrances(); };
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; pass(); });   // before the next paint, so nothing flashes
  });
  observer.observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  pass();
  booting = false;

  return () => {
    observer.disconnect();
    off.forEach((remove) => remove());
    delete document.documentElement.dataset.motion;
  };
}

/** Loads the animation libraries once the page is up and starts the decoration layer. A library that fails to load changes nothing. */
export function useEffects() {
  useEffect(() => {
    if (reducedMotion() || isLite()) return undefined;
    let stop = null, gone = false;
    afterLoad(600)
      .then(() => Promise.all(['vendor/gsap.min.js', 'vendor/MotionPathPlugin.min.js', 'vendor/lottie_light.min.js'].map(loadScript)))
      .then(() => loadScript('vendor/ScrollTrigger.min.js'))
      .then(() => { if (!gone) stop = start(); })
      .catch((error) => console.warn('motion layer not started', error));
    return () => { gone = true; stop?.(); };
  }, []);
}
