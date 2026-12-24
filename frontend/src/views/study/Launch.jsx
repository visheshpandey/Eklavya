// The Study room's way in: a ring of your topics you can drag or turn with the arrow keys, and the ways to study.
// The ring turns every frame, so its animation writes styles straight to the buttons through refs instead of re-rendering React.
import { useEffect, useRef } from 'react';
import { notes, session, showView, startMode } from '../../core.js';
import { useSelector, useT } from '../../hooks.js';
import { selectDashboard, selectSelectedTopicId } from '../../../js/state/selectors.js';
import { angleToFront, easeAngle, frontIndex, helpLine, orbitPositions, orbitRadius, orbitTag, pickChoices, turnBy } from '../../../js/lib/orbit.js';
import { MASTERY_HELP } from '../../../js/lib/progress-text.js';
import { SESSION_MODE } from '../../../js/lib/protocol.js';
import { openWritten } from '../../ui/WrittenPractice.jsx';
import { openTwin } from '../../ui/TwinPaper.jsx';
import { openCase } from '../../ui/CaseTalk.jsx';

// Nine ways to study, in three groups. 'written', 'twin' and 'case' open their own window.
const GROUPS = [['pg.groupLearn', ['learn', 'revise', 'free']], ['pg.groupTest', ['test', 'viva', 'written', 'debate']], ['pg.groupOwn', ['twin', 'case']]];
const WINDOWS = { written: openWritten, twin: openTwin, case: openCase };
const TEXT_KEYS = { written: ['wr.title', 'wr.writtenText', 'wr.writtenTag'], twin: ['tw.title', 'tw.text', 'tw.tag'], case: ['cs.title', 'cs.text', 'cs.tag'] };

function Orbit({ topics, selected }) {
  const host = useRef(null);
  const ring = useRef(null);
  const motion = useRef({ angle: 0, velocity: 0, target: null, drag: null, paused: false, moved: false, radius: orbitRadius(600), lastX: 0, lastAt: 0 });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const layout = () => {
    const m = motion.current;
    const nodes = [...(ring.current?.children ?? [])];
    orbitPositions(nodes.length, m.angle).forEach((p) => {
      const node = nodes[p.index];
      node.style.transform = `rotateY(${p.degrees.toFixed(2)}deg) translateZ(${m.radius.toFixed(0)}px)`;
      node.style.opacity = p.opacity.toFixed(3);
      node.style.pointerEvents = p.back ? 'none' : '';
      node.tabIndex = p.back ? -1 : 0;
      if (p.back) node.setAttribute('aria-hidden', 'true'); else node.removeAttribute('aria-hidden');
    });
  };

  const ids = topics.map((tp) => tp.topic_id).join(',');
  useEffect(() => {   // the picked topic turns to the front and stays there
    const index = topics.findIndex((tp) => tp.topic_id === selected);
    const m = motion.current;
    m.target = index >= 0 ? angleToFront(index, topics.length, m.angle) : null;
    layout();
  }, [selected, ids]);

  useEffect(() => {
    const m = motion.current;
    let frame = null, last = 0;
    const tick = (time) => {
      const dt = last ? Math.min(64, time - last) : 16;
      last = time;
      if (!m.drag && Math.abs(m.velocity) > 0.0004) { m.angle += m.velocity * dt; m.velocity *= 0.94 ** (dt / 16); m.target = null; }
      else if (m.target !== null && !m.drag) m.angle = reduce ? m.target : easeAngle(m.angle, m.target, dt);
      else if (!m.paused && !m.drag && !reduce) m.angle -= dt * 0.012;
      layout();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const node = host.current;   // captured: the watcher can still fire while the screen is closing
    const size = new ResizeObserver(() => { m.radius = orbitRadius(node.clientWidth || 600); });
    size.observe(node);
    const move = (event) => {
      if (!m.drag) return;
      const dx = event.clientX - m.drag.x;
      if (Math.abs(dx) > 6) { m.moved = true; host.current.classList.add('dragging'); }
      m.angle = m.drag.from + dx * 0.35;
      const at = performance.now();
      if (at > m.lastAt) m.velocity = (0.35 * (event.clientX - m.lastX)) / Math.max(8, at - m.lastAt);
      m.lastX = event.clientX; m.lastAt = at;
    };
    const up = () => { if (m.drag) { m.drag = null; host.current?.classList.remove('dragging'); if (performance.now() - m.lastAt > 90 || reduce) m.velocity = 0; } };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    return () => { cancelAnimationFrame(frame); size.disconnect(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  }, []);

  const m = motion.current;
  const { t } = useT();
  return (
    <div className="orbit" id="orbit" ref={host} role="group" aria-label="Topics you can study. Drag or use the arrow keys to turn."
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') m.paused = true; }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') m.paused = false; }}
      onFocus={() => { m.paused = true; }} onBlur={() => { m.paused = false; }}
      onPointerDown={(e) => { Object.assign(m, { target: null, drag: { x: e.clientX, from: m.angle }, moved: false, velocity: 0, lastX: e.clientX, lastAt: performance.now() }); }}
      onClickCapture={(e) => { if (m.moved) { e.stopPropagation(); e.preventDefault(); m.moved = false; } }}
      onKeyDown={(e) => { const step = turnBy(topics.length, e.key); if (!step) return; e.preventDefault(); m.target = null; m.angle += step; layout(); ring.current.children[frontIndex(topics.length, m.angle)]?.focus(); }}>
      <div className="ring" id="ring" ref={ring}>
        {topics.map((topic, i) => (
          <button key={topic.topic_id} className="onode" type="button" aria-pressed={topic.topic_id === selected} onClick={() => notes.openTopic(topic.topic_id)}>
            <small>{topic.topic_id === selected ? 'Studying' : orbitTag(topic.mastery_score, selected == null && i === 0 && topics.length > 1 && topic.mastery_score < 60)}</small>{topic.topic_name}
          </button>
        ))}
      </div>
      {topics.length === 0 && <div className="orbit-empty"><b>No topics yet</b><span>Add your notes and your topics will turn here.</span><button className="btn btn-primary" type="button" onClick={() => showView('library')}>Add notes ↗</button></div>}
      <span className="mono orbit-hint" id="orbitHint">{t('pg.drag')}</span>
    </div>
  );
}

export function Launch() {
  const { t } = useT();
  const dashboard = useSelector(selectDashboard);
  const selected = useSelector(selectSelectedTopicId);
  const topics = pickChoices(dashboard?.mastery, selected, 8);
  const chosen = topics.find((tp) => tp.topic_id === selected) ?? (dashboard?.mastery ?? []).find((tp) => tp.topic_id === selected);
  const start = (mode) => {
    if (mode === 'free') { session.start(SESSION_MODE.FREE); return; }
    const topicId = selected ?? topics[0]?.topic_id ?? null;
    if (topicId == null) { showView('library'); return; }
    startMode(mode, topicId, mode === 'debate' ? { side: 'for', motion: '', style: 'friendly' } : undefined);
  };
  return (
    <div id="studyIntro">
      <div className="studyhead">
        <div>
          <span className="mono">{t('pg.session')}</span>
          <h2>A real conversation<br /><em>{t('pg.withNotes')}</em></h2>
          <p>{t('pg.sessionText')}</p>
          <button className="btn btn-primary" id="startTalk" type="button" onClick={() => start('free')}>{t('pg.startVoice')}</button>
        </div>
        <div className="wave" aria-hidden="true">{[[30, 0], [58, 0.3], [86, 0.6], [44, 0.9], [96, 0.2], [52, 0.5], [72, 0.8], [36, 0.1]].map(([bar, d]) => <i key={bar} style={{ '--bar': `${bar}px`, '--d': d }} />)}</div>
      </div>
      <div className="section"><div><span className="mono">{t('pg.pickTopic')}</span><h2 className="section-title">{t('pg.begin')}</h2></div></div>
      <Orbit topics={topics} selected={selected} />
      <div className="section"><div><span className="mono">{t('pg.wayIn')}</span><h2 className="section-title">{t('pg.help')}</h2></div></div>
      <p className="studyfor mono" id="studyFor" role="status" title={MASTERY_HELP}>{helpLine({ selectedName: chosen?.topic_name, weakestName: topics[0]?.topic_name })}</p>
      <div id="modes">
        {GROUPS.map(([heading, modes]) => (
          <div key={heading} role="group" aria-label={t(heading)}>
            <h3 className="mono modes-group">{t(heading)}</h3>
            <div className="modes">
              {modes.map((mode) => {
                const [name, text, tag] = TEXT_KEYS[mode] ?? [`pg.${mode}`, `pg.${mode}Text`, `pg.${mode}Tag`];
                const open = WINDOWS[mode];
                return (
                  <button key={mode} className={`mode${mode === 'learn' ? ' feat' : ''}`} type="button" data-mode={mode} disabled={Boolean(open) && !topics.length}
                    onClick={() => (open ? open({ topicId: selected ?? topics[0]?.topic_id }) : start(mode))}>
                    <span className="serif-sm">{t(name)}</span><p>{t(text)}</p><span className="mono">{t(tag)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
