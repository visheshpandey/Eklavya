// The owner's student list: asks for the admin key, fetches /api/admin/students and shows a searchable table and one student's detail.
// The key lives in sessionStorage only (gone when the tab closes) and is sent in a header, never in the address.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { API_BASE } from '../../js/lib/config.js';
import { accuracyText, byRecent, doneText, filterStudents, joined, seen, totalActions, voiceLine } from '../../js/lib/admin-view.js';

const KEY = 'eklavya.adminKey';
const saved = () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
const remember = (value) => { try { if (value) sessionStorage.setItem(KEY, value); else sessionStorage.removeItem(KEY); } catch { /* private mode */ } };
const get = (path, key) => fetch(`${API_BASE}${path}`, { headers: { 'X-Admin-Key': key }, cache: 'no-store' });
const PROBLEMS = { 401: 'That key is not right.', 429: 'Too many wrong keys. Wait a minute and try again.', 404: 'The student list is switched off on this server (no ADMIN_KEY is set).' };

function Block({ title, rows }) {
  return <div className="ad-block"><h3>{title}</h3><ul>{(rows.length ? rows : ['Nothing yet']).map((text, i) => <li key={i}>{text}</li>)}</ul></div>;
}

function Reports() {
  const [rows, setRows] = useState(null);
  useEffect(() => { get('/api/admin/reports', saved()).then((res) => res.json()).then((d) => setRows(d.reports)).catch(() => setRows([])); }, []);
  if (!rows) return null;
  return (
    <section className="lv-card" aria-labelledby="ad-reports-title">
      <h2 id="ad-reports-title">{`Problems reported (${rows.length})`}</h2>
      <Block title="Newest first" rows={rows.map((r) => `${r.created_at} · student ${r.user_id} · ${r.kind}${r.question ? ` · "${r.question.slice(0, 80)}" (${r.marks} marks)` : ''}${r.message ? ` · ${r.message}` : ''}`)} />
    </section>
  );
}

function Detail({ id, onClose }) {
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    setD(null); setFailed(false);
    box.current.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    get(`/api/admin/students/${id}`, saved()).then((res) => { if (!res.ok) throw new Error(); return res.json(); }).then(setD).catch(() => setFailed(true));
  }, [id]);
  const now = Date.now();
  return (
    <section className="lv-card" id="ad-detail" ref={box} aria-labelledby="ad-detail-title">
      <div className="ad-tools"><h2 id="ad-detail-title">{failed ? 'Could not load this student. Try again.' : d ? d.name || d.email : 'Loading…'}</h2><button type="button" onClick={onClose}>Close</button></div>
      {d && (
        <div id="ad-detail-body">
          <dl className="ad-facts">{[['Email', d.email], ['Signed in with', d.sign_in.join(' + ') || '–'], ['Joined', joined(d.joined)], ['Last active', seen(d.last_active, now)], ['Language', d.language || '–'], ['Daily goal', `${d.daily_minutes || '–'} min`], ['Exam date', d.exam_date || 'not set'], ['Study groups', String(d.groups)], ['Quiz accuracy', accuracyText(d.quiz)], ['Voice, last 10 sessions', `${d.voice_minutes_recent} min`], ['Done so far', doneText(d.activity)]].map(([label, value]) => <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          <Block title="Topic mastery" rows={d.mastery.map((m) => `${m.topic}: ${m.score}%`)} />
          <Block title="Voice sessions" rows={d.voice.map((v) => `${seen(v.at, now)} · ${voiceLine(v)}`)} />
          <Block title="Notes uploaded" rows={d.notes.map((n) => `${n.file} · ${seen(n.at, now)}`)} />
          <Block title="Recent activity" rows={d.timeline.map((e) => `${seen(e.at, now)} · ${e.what}`)} />
        </div>
      )}
    </section>
  );
}

function Admin() {
  const [students, setStudents] = useState(null);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const [exporting, setExporting] = useState(false);

  const load = async (value) => {
    setError('');
    let res;
    try { res = await get('/api/admin/students', value); } catch { setError('Could not reach the server. It may be waking up: try again in a few seconds.'); return; }
    if (res.status === 401) remember('');
    if (!res.ok) { setError(PROBLEMS[res.status] ?? 'Something went wrong. Try again.'); return; }
    setStudents((await res.json()).students);
    remember(value);
  };
  useEffect(() => { if (saved()) load(saved()); }, []);

  const download = async () => {
    setExporting(true);
    try {
      const res = await get('/api/admin/export', saved());
      if (!res.ok) throw new Error();
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await res.blob()), download: `eklavya-data-${new Date().toISOString().slice(0, 10)}.json` });
      link.click();
      URL.revokeObjectURL(link.href);
    } catch { setError('The download failed. Try again.'); }
    setExporting(false);
  };
  const lock = () => { remember(''); setStudents(null); setOpen(null); setKey(''); };
  const now = Date.now();
  const shown = students ? byRecent(filterStudents(students, search)) : [];

  return (
    <>
      <header className="lv-head">
        <div><h1>Eklavya <em>students</em></h1><p className="lv-sub">Everyone who signed up, and what each person has done. Click a student for everything. Owner only.</p></div>
        {students && <div className="lv-status" role="status">{`${students.length} signed up`}</div>}
      </header>
      <main className="lv-main">
        {!students && (
          <form className="lv-card ad-gate" autoComplete="off" onSubmit={(e) => { e.preventDefault(); load(key.trim()); }}>
            <label htmlFor="ad-key">Admin key</label>
            <div className="ad-row"><input id="ad-key" type="password" autoComplete="off" spellCheck="false" required value={key} onChange={(e) => setKey(e.target.value)} /><button type="submit">Open</button></div>
            <p className="ad-error" role="alert" hidden={!error}>{error}</p>
          </form>
        )}
        {students && (
          <section className="lv-card" aria-labelledby="ad-list-title">
            <div className="ad-tools">
              <h2 id="ad-list-title">Students</h2>
              <input id="ad-search" type="search" placeholder="Search name or email" aria-label="Search students" value={search} onChange={(e) => setSearch(e.target.value)} />
              <button type="button" onClick={() => load(saved())}>Refresh</button>
              <button type="button" disabled={exporting} title="Every table as one JSON file, without passwords or tokens" onClick={download}>{exporting ? 'Preparing…' : 'Download all data'}</button>
              <button type="button" onClick={lock}>Lock</button>
            </div>
            <p className="ad-error" role="alert" hidden={!error}>{error}</p>
            <div className="ad-scroll">
              <table className="ad-table">
                <thead><tr>{['Student', 'Email', 'Signed in with', 'Joined', 'Last active', 'Done so far', 'Settings'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                  {!shown.length && <tr><td className="ad-empty" colSpan={7}>{students.length ? 'No one matches that search.' : 'No one has signed up yet.'}</td></tr>}
                  {shown.map((s) => (
                    <tr key={s.id} className="ad-click" tabIndex={0} onClick={() => setOpen(s.id)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(s.id); }}>
                      <td className="ad-name">{s.name || '(no name)'}</td><td className="ad-mono">{s.email}</td><td>{s.sign_in.join(' + ') || '–'}</td><td>{joined(s.joined)}</td><td>{seen(s.last_active, now)}</td>
                      <td>{totalActions(s.activity) ? doneText(s.activity) : 'nothing yet'}</td><td>{`${s.language || '–'} · ${s.daily_minutes || '–'} min/day${s.exam_date ? ` · exam ${s.exam_date}` : ''}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {students && open != null && <Detail id={open} onClose={() => setOpen(null)} />}
        {students && <Reports />}
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<Admin />);
