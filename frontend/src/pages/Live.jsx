// The public live dashboard: asks /api/live every few seconds and draws anonymous counts, the 30-minute chart and the feed.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { API_BASE } from '../../js/lib/config.js';
import { REFRESH_MS, barHeights, feedItems, statusText, totalRows } from '../../js/lib/live-view.js';

function Live() {
  const [snap, setSnap] = useState(null);
  const [status, setStatus] = useState({ ok: null, when: null });
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/live`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        if (alive) { setSnap(data); setStatus({ ok: true, when: new Date() }); }
      } catch { if (alive) setStatus({ ok: false }); }   // the free server may be waking up: keep the last numbers and try again
    };
    tick();
    const timer = setInterval(() => { if (!document.hidden) tick(); }, REFRESH_MS);
    const visible = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', visible);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, []);
  const feed = snap ? feedItems(snap.feed, Date.parse(`${snap.as_of.replace(' ', 'T')}Z`)) : [];
  return (
    <>
      <header className="lv-head">
        <div><h1>Eklavya <em>live</em></h1><p className="lv-sub">What students are doing right now. Counts only: no names, no questions.</p></div>
        <div className="lv-status" role="status" data-ok={status.ok === null ? undefined : status.ok ? 'yes' : 'no'}><span className="lv-dot" aria-hidden="true" /><span>{status.ok === null ? 'Connecting…' : statusText(status.ok, status.when)}</span></div>
      </header>
      <main className="lv-main">
        <section className="lv-hero" aria-label="Right now">
          {[[snap?.active_now ?? 0, 'students active now'], [snap?.today ?? 0, 'actions today'], [snap?.voice_minutes ?? 0, 'voice minutes, all time'], [snap?.ask.average_ms ? `${(snap.ask.average_ms / 1000).toFixed(1)}s` : '–', 'avg answer time']].map(([n, cap]) => <div className="lv-big" key={cap}><span className="lv-num">{n}</span><span className="lv-cap">{cap}</span></div>)}
        </section>
        <section className="lv-card" aria-labelledby="lv-chart-title">
          <h2 id="lv-chart-title">Activity, last 30 minutes</h2>
          <div className="lv-bars" role="img" aria-label="Activity per minute for the last 30 minutes">{snap && barHeights(snap.activity).map((pct, i) => <span key={i} className={pct ? 'lv-bar' : 'lv-bar quiet'} style={{ height: `${pct}%` }} title={`${snap.activity[i]} actions`} />)}</div>
          <div className="lv-axis"><span>30 min ago</span><span>now</span></div>
        </section>
        <div className="lv-cols">
          <section className="lv-card" aria-labelledby="lv-feed-title"><h2 id="lv-feed-title">Live feed</h2>
            <ul className="lv-feed" aria-live="polite">{snap && !feed.length && <li className="lv-empty">Quiet right now. Activity shows up here as it happens.</li>}{feed.map((item, i) => <li key={i} className={`lv-item k-${item.kind}`}><span className="lv-who">{item.who}</span><span className="lv-what">{item.what}</span><span className="lv-when">{item.when}</span></li>)}</ul>
          </section>
          <section className="lv-card" aria-labelledby="lv-total-title"><h2 id="lv-total-title">All time</h2>
            <dl className="lv-totals">{snap && totalRows(snap.totals).map(([label, value]) => <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>
        </div>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<Live />);
