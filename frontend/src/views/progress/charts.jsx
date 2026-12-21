// Progress pictures: the big mastery ring, "Mastery by subject" rows, and "Mastery over time" (a line chart with a keyboard and
// pointer readout, a legend and a table view).
import { useEffect, useRef, useState } from 'react';
import { useSelector } from '../../hooks.js';
import { selectDashboard, selectProgress } from '../../../js/state/selectors.js';
import { CIRCUMFERENCE, ringColor } from '../../../js/lib/ring.js';
import { MASTERY_HELP } from '../../../js/lib/progress-text.js';
import { groupSubjects, masteryStatus } from '../../../js/lib/subjects.js';
import { buildSeries, MAX_SERIES, valuesAt } from '../../../js/lib/chart-data.js';
import { round1 } from '../../../js/lib/format.js';
import { Icon } from '../../ui/Icon.jsx';

export function MasteryRing() {
  const mastery = useSelector(selectDashboard)?.mastery ?? [];
  const begun = mastery.filter((row) => row.started !== false);
  const percent = begun.length ? Math.round(begun.reduce((sum, row) => sum + row.mastery_score, 0) / begun.length) : 0;
  return (
    <div id="masteryRing" className="mring">
      <svg viewBox="0 0 120 120" className="mring-svg" role="img" aria-label={begun.length ? `Average mastery ${percent}%` : 'Mastery not started'}>
        <title>{MASTERY_HELP}</title>
        <circle className="bg" cx="60" cy="60" r="44" fill="none" strokeWidth="9" />
        <circle className="fg" cx="60" cy="60" r="44" fill="none" strokeWidth="9" strokeLinecap="round" transform="rotate(-90 60 60)"
          style={{ stroke: ringColor(percent), strokeDasharray: CIRCUMFERENCE.toFixed(2), strokeDashoffset: (CIRCUMFERENCE * (1 - percent / 100)).toFixed(2) }} />
        <text className="mring-num" x="60" y="64" textAnchor="middle">{begun.length ? `${percent}%` : 'New'}</text>
        <text className="mring-cap" x="60" y="82" textAnchor="middle">MASTERY</text>
      </svg>
    </div>
  );
}

const FILL = { strong: 'var(--ok-fill)', grow: 'var(--ochre)', low: 'var(--terracotta)' };

export function MasteryRows() {
  const subjects = groupSubjects(useSelector(selectDashboard)?.mastery ?? []);
  if (!subjects.length) return <div id="masteryRows"><p className="hint">Your subjects and their mastery appear here once you add notes.</p></div>;
  return (
    <div id="masteryRows">
      {subjects.map((s) => (
        <div className="mrow" key={s.id}>
          <div><b>{s.name}</b><small>{`${s.topics} topic${s.topics === 1 ? '' : 's'}`}</small></div>
          <span className="bar" role="img" aria-label={s.mastery === null ? 'Not started' : `${s.mastery}% mastery, ${masteryStatus(s.mastery).label}`}>
            <i style={s.mastery === null ? { width: 0 } : { width: `${s.mastery}%`, background: FILL[masteryStatus(s.mastery).key] }} />
          </span>
          <strong>{s.mastery === null ? 'Not started' : `${s.mastery}%`}</strong>
        </div>
      ))}
    </div>
  );
}

const HEIGHT = 250;
const MARGIN = { top: 28, bottom: 36, left: 40 };
const colourOf = (i) => (i < MAX_SERIES ? `var(--series-${i + 1})` : 'var(--series-muted)');
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}...` : text);

function Frame({ data, width, summary }) {
  const [active, setActive] = useState(null);
  const tip = useRef(null);
  const frame = useRef(null);
  const colored = data.series.slice(0, MAX_SERIES);
  const innerH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const yPos = (y) => MARGIN.top + (1 - y / 100) * innerH;
  const lastY = (s) => s.points[s.points.length - 1].y;
  const ends = colored.map((s) => yPos(lastY(s))).sort((a, b) => a - b);
  const labelled = width >= 560 && ends.every((y, i) => i === 0 || y - ends[i - 1] >= 15);
  const right = labelled ? 150 : 14;
  const innerW = width - MARGIN.left - right;
  const xPos = (x) => MARGIN.left + (x / data.xMax) * innerW;
  const linePath = (series) => series.points.map((p, k) => `${k ? 'L' : 'M'}${xPos(p.x)},${yPos(p.y)}`).join(' ');
  const clampX = (x) => Math.min(data.xMax, Math.max(0, x));
  const x = active === null ? null : clampX(active);

  useEffect(() => {   // the tooltip sits beside the crosshair, flipped when it would leave the frame
    if (x === null || !tip.current) return;
    const left = xPos(x) + 14;
    tip.current.style.left = `${left + tip.current.offsetWidth > frame.current.clientWidth ? Math.max(8, xPos(x) - tip.current.offsetWidth - 14) : left}px`;
  });

  const ticks = [];
  const step = Math.max(1, Math.ceil(data.xMax / 6));
  for (let n = 0; n <= data.xMax; n += step) ticks.push(n);
  const move = (e) => {
    const box = e.currentTarget.querySelector('svg').getBoundingClientRect();
    setActive(clampX(Math.round(((((e.clientX - box.left) / box.width) * width - MARGIN.left) / innerW) * data.xMax)));
  };
  const key = (e) => {
    if (e.key === 'Escape') { setActive(null); return; }
    const at = x ?? data.xMax;
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: data.xMax }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setActive(clampX(next));
  };
  return (
    <div ref={frame} className="chart-frame" tabIndex={0} role="group" aria-label={`Mastery over time. ${summary} Use the left and right arrow keys to read each answer.`}
      onPointerMove={move} onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)} onFocus={() => setActive((v) => v ?? data.xMax)} onKeyDown={key}>
      <svg viewBox={`0 0 ${width} ${HEIGHT}`} width={width} height={HEIGHT} aria-hidden="true" focusable="false" style={{ touchAction: 'pan-y' }}>
        {[0, 25, 50, 75, 100].map((tick) => (
          <g key={tick}><line className={tick === 0 ? 'axis' : 'grid'} x1={MARGIN.left} x2={width - right} y1={yPos(tick)} y2={yPos(tick)} /><text x={MARGIN.left - 8} y={yPos(tick) + 4} textAnchor="end">{tick}</text></g>
        ))}
        {ticks.map((n) => <text key={n} x={xPos(n)} y={HEIGHT - 16} textAnchor="middle">{n === 0 ? 'start' : n}</text>)}
        <text x={MARGIN.left + innerW / 2} y={HEIGHT - 2} textAnchor="middle">Answer number</text>
        <text x="4" y="10">Mastery %</text>
        {x !== null && <line className="crosshair" x1={xPos(x)} x2={xPos(x)} y1={MARGIN.top} y2={MARGIN.top + innerH} />}
        {data.series.slice(MAX_SERIES).map((line, i) => <path key={line.topicId} className="line" style={{ stroke: colourOf(MAX_SERIES + i) }} opacity="0.7" d={linePath(line)} />)}
        {colored.map((line, i) => (
          <g key={line.topicId}>
            <path className="line" style={{ stroke: colourOf(i) }} d={linePath(line)} />
            {line.points.filter((p) => p.correct !== null).map((p) => <circle key={p.x} className="dot" cx={xPos(p.x)} cy={yPos(p.y)} r="4" style={p.correct ? { fill: colourOf(i) } : { fill: 'var(--surface)', stroke: colourOf(i) }} />)}
            {labelled && <text className="end-label" x={xPos(line.points[line.points.length - 1].x) + 10} y={yPos(lastY(line)) + 4}>{clip(line.name, 24)}</text>}
          </g>
        ))}
      </svg>
      {x !== null && (
        <div ref={tip} className="tooltip" style={{ top: MARGIN.top + 8 }}>
          <div className="tooltip-title">{x === 0 ? 'Before the first answer' : `After answer ${x}`}</div>
          {valuesAt(data.series, x).filter((v) => !v.other && v.value !== null).map((v) => (
            <div className="tooltip-row" key={v.topicId}>
              <span className="key" style={{ background: colourOf(data.series.findIndex((s) => s.topicId === v.topicId)) }} /><span className="name">{v.name}</span><strong>{`${round1(v.value)}%`}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MasteryChart() {
  const rows = useSelector(selectProgress);
  const [table, setTable] = useState(false);
  const [width, setWidth] = useState(640);
  const root = useRef(null);
  useEffect(() => {
    const node = root.current;
    const observer = new ResizeObserver(() => { const w = Math.floor(node.clientWidth); if (w) setWidth((old) => (Math.abs(w - old) > 8 ? w : old)); });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const data = rows === null ? null : buildSeries(rows);
  let body;
  if (!data) body = <p className="empty">Loading...</p>;
  else if (!data.answers) body = <div className="empty-state"><strong>No answers yet</strong><p>Take a voice test on any topic and your mastery will be charted here, answer by answer.</p></div>;
  else {
    const lead = data.series[0];
    const answers = lead.points.length - 1;
    const others = data.series.length - 1;
    const summary = `${lead.name} went from ${round1(lead.points[0].y)}% to ${round1(lead.points.at(-1).y)}% over ${answers} ${answers === 1 ? 'answer' : 'answers'}`
      + (others ? `, and you practised ${others} other ${others === 1 ? 'topic' : 'topics'}.` : '.');
    body = (
      <>
        <div className="chart-bar"><p className="hint">{summary}</p><button className="btn btn-secondary" type="button" aria-pressed={table} onClick={() => setTable(!table)}><Icon name={table ? 'chart-line' : 'table'} size={18} />{table ? 'View as chart' : 'View as table'}</button></div>
        {table ? (
          <table className="chart-table"><caption>Every answer, oldest first</caption>
            <thead><tr>{['Answer', 'Topic', 'Result', 'Mastery after'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.topic_name}</td><td>{r.is_correct ? 'Correct' : 'Wrong'}</td><td>{`${round1(r.mastery_after)}%`}</td></tr>)}</tbody>
          </table>
        ) : (
          <>
            <Frame data={data} width={Math.max(300, width - 34)} summary={summary} />
            {data.series.length > 1 && (
              <ul className="legend" aria-label="Legend">
                {data.series.slice(0, MAX_SERIES).map((s, i) => <li key={s.topicId}><span className="key" style={{ background: colourOf(i) }} /><span>{s.name}</span></li>)}
                {data.hiddenTopics > 0 && <li><span className="key" style={{ background: 'var(--series-muted)' }} /><span>{`${data.hiddenTopics} more ${data.hiddenTopics === 1 ? 'topic' : 'topics'} (see the table)`}</span></li>}
              </ul>
            )}
            <p className="hint">Filled dot: correct answer. Hollow dot: wrong answer.</p>
          </>
        )}
      </>
    );
  }
  return <div id="chart" className="chart" ref={root}>{body}</div>;
}
