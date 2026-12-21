// Concept map: topics as circles on an ellipse, linked when one topic's notes talk about another. Hover or focus dims what is not
// linked; selecting a circle shows its card with "Learn this", "Test me" and "Ask about it". A text list says the same for screen readers.
import { useEffect, useRef, useState } from 'react';
import { bus, showView, startMode } from '../../core.js';
import { useSelector, useT } from '../../hooks.js';
import { selectConceptMap } from '../../../js/state/selectors.js';
import { masteryStatus } from '../../../js/lib/subjects.js';
import { sparkline } from '../../../js/lib/sparkline.js';
import { masteryHistory } from '../../../js/lib/mastery-history.js';
import { ellipseLayout, mapCanvas, placeLabels, wrapFull } from '../../../js/lib/map-layout.js';
import { SESSION_MODE } from '../../../js/lib/protocol.js';
import { useGraph3d } from '../../motion.js';

const statusOf = (node) => (node.started === false ? { key: 'new', label: 'Not started' } : masteryStatus(node.mastery));
const dot = (key) => (key === 'strong' || key === 'grow' || key === 'new' ? key : 'low');

function Spark({ id, size }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = sparkline(masteryHistory.values(id), size);
    ref.current.replaceChildren(...(node ? [node] : []));
  });
  return <span ref={ref} />;
}

export function ConceptMap() {
  // the 3D map sits above the drawn one; the drawn map and its cards stay underneath
  const map = useSelector(selectConceptMap);
  const { t } = useT();
  const [selected, setSelected] = useState(() => bus.mapTopic ?? null);
  const [hover, setHover] = useState(null);
  const [tipNode, setTip] = useState(null);
  const [width, setWidth] = useState(900);
  const [, setHistory] = useState(0);
  const root = useRef(null);
  useEffect(() => {
    bus.mapTopic = null;
    const node = root.current;   // captured: the watcher can still fire while the screen is closing
    const observer = new ResizeObserver(() => { const w = Math.round(node.clientWidth); if (w) setWidth((old) => (Math.abs(w - old) >= 24 ? w : old)); });
    observer.observe(node);
    const history = () => setHistory((n) => n + 1);
    document.addEventListener('eklavya:mastery-history', history);
    return () => { observer.disconnect(); document.removeEventListener('eklavya:mastery-history', history); };
  }, []);

  const graph = useGraph3d(map, selected, (id) => { setSelected(id); document.getElementById('mapDetail')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  const nodes = map?.nodes ?? [];
  if (!nodes.length) {
    return <><div id="graph3d" className="graph3d" ref={graph} hidden /><div id="conceptMap" className="concept-map" ref={root}><div className="empty-state"><p>Add notes to see how your ideas connect.</p><button className="btn btn-primary" type="button" onClick={() => showView('library')}>Add notes ↗</button></div></div></>;
  }
  const lines = nodes.map((n) => wrapFull(n.topic, 2, 14));
  const longest = Math.max(...lines.flat().map((l) => l.length), 10);
  const canvas = mapCanvas(nodes.length, width - 28, longest);
  const points = ellipseLayout(nodes.length, canvas);
  const placed = placeLabels(points, lines, { W: canvas.W, H: canvas.H, nodeRadius: canvas.nodeRadius });
  const at = new Map(nodes.map((n, i) => [n.id, points[i]]));
  const names = new Map(nodes.map((n) => [n.id, n.topic]));
  const neighbours = (id) => map.links.filter((l) => l.source === id || l.target === id).map((l) => (l.source === id ? l.target : l.source));
  const maxWeight = Math.max(1, ...map.links.map((l) => l.weight));
  const chosen = nodes.some((n) => n.id === selected) ? selected : null;
  const lit = hover ?? chosen;
  const near = lit == null ? [] : neighbours(lit);
  // with nothing selected the panel shows the weakest started topic (else the first), so it is never an empty box
  const shown = nodes.find((n) => n.id === chosen) ?? [...nodes].filter((n) => n.started !== false).sort((a, b) => a.mastery - b.mastery)[0] ?? nodes[0];
  const linked = neighbours(shown.id).map((id) => names.get(id));
  const study = (mode) => { showView('study'); startMode(mode, shown.id); };
  const ask = () => { bus.askQuestion = `Explain ${shown.topic} in simple words.`; showView('ask'); };
  const enter = (node) => { setTip(node.id); setHover(node.id); };
  const leave = () => { setTip(null); setHover(null); };
  const tipped = nodes.find((n) => n.id === tipNode);

  return (
    <>
    <div id="graph3d" className="graph3d" ref={graph} hidden />
    <div id="conceptMap" className="concept-map" ref={root}>
      <div className="map-frame drawn">
        <svg viewBox={`0 0 ${canvas.W} ${canvas.H}`} className="map-svg">
          {map.links.map((link) => {
            const a = at.get(link.source), b = at.get(link.target);
            return a && b ? <line key={`${link.source}-${link.target}`} className={`map-link${lit != null && (link.source === lit || link.target === lit) ? ' hot' : ''}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={1 + (2 * link.weight) / maxWeight} /> : null;
          })}
          {nodes.map((node, i) => {
            const p = points[i], spot = placed[i], status = statusOf(node), percent = Math.round(node.mastery);
            const dim = lit != null && node.id !== lit && !near.includes(node.id);
            return (
              <g key={node.id} className={`map-node${dim ? ' dim' : ''}`} role="button" tabIndex={0} aria-pressed={node.id === chosen}
                aria-label={node.started === false ? `${node.topic}, not started` : `${node.topic}, ${percent}%, ${status.label}`}
                onPointerEnter={(e) => { if (e.pointerType !== 'touch') enter(node); }} onPointerLeave={(e) => { if (e.pointerType !== 'touch') leave(); }}
                onFocus={() => enter(node)} onBlur={leave} onClick={() => setSelected(node.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(node.id); } }}>
                <circle cx={p.x} cy={p.y} r={canvas.nodeRadius} className={`map-dot st-${dot(status.key)}`} />
                <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className="map-pct" style={{ fontSize: 13 }}>{node.started === false ? '·' : percent}</text>
                <text x={spot.x} y={spot.y} className="map-label" textAnchor={spot.anchor} dominantBaseline="central">
                  {spot.lines.map((line, k) => <tspan key={k} x={spot.x} y={spot.y - ((spot.lines.length - 1) * 16) / 2 + k * 16}>{line}</tspan>)}
                </text>
              </g>
            );
          })}
        </svg>
        {tipped && <div className="map-tip" role="status" style={{ left: `${(at.get(tipped.id).x / canvas.W) * 100}%`, top: `${((at.get(tipped.id).y - canvas.nodeRadius) / canvas.H) * 100}%` }}>{tipped.started === false ? `${tipped.topic}, not started` : `${tipped.topic}, ${Math.round(tipped.mastery)}%`}</div>}
      </div>
      <div className="maplegend">{[['strong', 'Strong · 80%+'], ['grow', 'Growing · 60–79%'], ['low', 'Revisit · below 60%'], ['new', 'Not started']].map(([key, label]) => <span key={key}><i className={`st-${key}`} />{label}</span>)}</div>
      <div className="card detail" id="mapDetail">
        <div>
          <span className="mono">{shown.started === false ? 'Not started' : `${statusOf(shown).label} · ${Math.round(shown.mastery)}% mastery`}</span>
          <h3 className="serif-sm">{shown.topic}</h3>
          <Spark id={shown.id} size={{ width: 120, height: 32 }} />
          <p>{linked.length ? `Connects to ${linked.join(', ')}.` : 'No links found in your notes yet.'}</p>
        </div>
        <div className="acts">
          <button className="btn btn-primary" type="button" onClick={() => study(SESSION_MODE.LEARN)}>Learn this ↗</button>
          <button className="btn btn-secondary" type="button" onClick={() => study(SESSION_MODE.TEST)}>Test me</button>
          <button className="btn btn-secondary" type="button" onClick={ask}>Ask about it</button>
        </div>
      </div>
      <ul className="map-list visually-hidden">
        {nodes.map((n) => {
          const links = neighbours(n.id).map((id) => names.get(id));
          return <li key={n.id}><button className="link-btn" type="button" onClick={() => setSelected(n.id)}>{`${n.topic} · ${n.started === false ? 'not started' : `${Math.round(n.mastery)}%`}`}</button><Spark id={n.id} /><span className="hint">{links.length ? t('map.links', { list: links.join(', ') }) : t('map.alone')}</span></li>;
        })}
      </ul>
    </div>
    </>
  );
}
