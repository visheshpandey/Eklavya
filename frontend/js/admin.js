// The owner's student list: asks for the admin key, fetches /api/admin/students and draws a searchable table.
// The key lives in sessionStorage only (gone when the tab closes) and is sent in a header, never in the address. Everything is drawn with textContent.
import { API_BASE } from './lib/config.js';
import { filterStudents, byRecent, totalActions, seen, joined, doneText, voiceLine, accuracyText } from './lib/admin-view.js';

const $ = (id) => document.getElementById(id);
const KEY = 'eklavya.adminKey';
let students = [];

const store = {
  get() { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } },
  set(value) { try { value ? sessionStorage.setItem(KEY, value) : sessionStorage.removeItem(KEY); } catch { /* private mode: the key just is not remembered */ } },
};

function cell(text, className) {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function block(title, rows) {
  const box = document.createElement('div');
  box.className = 'ad-block';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const list = document.createElement('ul');
  list.append(...(rows.length ? rows : ['Nothing yet']).map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  box.append(heading, list);
  return box;
}

function facts(pairs) {
  const dl = document.createElement('dl');
  dl.className = 'ad-facts';
  for (const [label, value] of pairs) dl.append(Object.assign(document.createElement('dt'), { textContent: label }), Object.assign(document.createElement('dd'), { textContent: value }));
  return dl;
}

function drawDetail(d) {
  const now = Date.now();
  $('ad-detail-title').textContent = d.name || d.email;
  $('ad-detail-body').replaceChildren(
    facts([['Email', d.email], ['Signed in with', d.sign_in.join(' + ') || '–'], ['Joined', joined(d.joined)], ['Last active', seen(d.last_active, now)],
      ['Language', d.language || '–'], ['Daily goal', `${d.daily_minutes || '–'} min`], ['Exam date', d.exam_date || 'not set'], ['Study groups', String(d.groups)],
      ['Quiz accuracy', accuracyText(d.quiz)], ['Voice, last 10 sessions', `${d.voice_minutes_recent} min`], ['Done so far', doneText(d.activity)]]),
    block('Topic mastery', d.mastery.map((m) => `${m.topic}: ${m.score}%`)),
    block('Voice sessions', d.voice.map((v) => `${seen(v.at, now)} · ${voiceLine(v)}`)),
    block('Notes uploaded', d.notes.map((n) => `${n.file} · ${seen(n.at, now)}`)),
    block('Recent activity', d.timeline.map((e) => `${seen(e.at, now)} · ${e.what}`)));
}

async function openStudent(id) {
  const box = $('ad-detail');
  box.hidden = false;
  $('ad-detail-title').textContent = 'Loading…';
  $('ad-detail-body').replaceChildren();
  box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  try {
    const res = await fetch(`${API_BASE}/api/admin/students/${id}`, { headers: { 'X-Admin-Key': store.get() }, cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    drawDetail(await res.json());
  } catch {
    $('ad-detail-title').textContent = 'Could not load this student. Try again.';
  }
}

function row(s, nowMs) {
  const tr = document.createElement('tr');
  tr.tabIndex = 0;
  tr.className = 'ad-click';
  tr.addEventListener('click', () => openStudent(s.id));
  tr.addEventListener('keydown', (event) => { if (event.key === 'Enter') openStudent(s.id); });
  const name = cell(s.name || '(no name)', 'ad-name');
  tr.append(name, cell(s.email, 'ad-mono'), cell(s.sign_in.join(' + ') || '–'), cell(joined(s.joined)), cell(seen(s.last_active, nowMs)),
    cell(totalActions(s.activity) ? doneText(s.activity) : 'nothing yet'),
    cell(`${s.language || '–'} · ${s.daily_minutes || '–'} min/day${s.exam_date ? ` · exam ${s.exam_date}` : ''}`));
  return tr;
}

function draw() {
  const shown = byRecent(filterStudents(students, $('ad-search').value));
  const now = Date.now();
  $('ad-body').replaceChildren(...(shown.length ? shown.map((s) => row(s, now)) : [Object.assign(document.createElement('tr'), {})]));
  if (!shown.length) {
    const td = cell(students.length ? 'No one matches that search.' : 'No one has signed up yet.', 'ad-empty');
    td.colSpan = 7;
    $('ad-body').firstChild.append(td);
  }
  const count = $('ad-count');
  count.hidden = false;
  count.textContent = `${students.length} signed up`;
}

function fail(message) {
  const box = $('ad-error');
  box.textContent = message;
  box.hidden = false;
}

async function load(key) {
  $('ad-error').hidden = true;
  let res;
  try {
    res = await fetch(`${API_BASE}/api/admin/students`, { headers: { 'X-Admin-Key': key }, cache: 'no-store' });
  } catch {
    return fail('Could not reach the server. It may be waking up: try again in a few seconds.');
  }
  if (res.status === 401) { store.set(''); return fail('That key is not right.'); }
  if (res.status === 429) return fail('Too many wrong keys. Wait a minute and try again.');
  if (res.status === 404) return fail('The student list is switched off on this server (no ADMIN_KEY is set).');
  if (!res.ok) return fail('Something went wrong. Try again.');
  students = (await res.json()).students;
  store.set(key);
  $('ad-gate').hidden = true;
  $('ad-list-card').hidden = false;
  draw();
}

$('ad-gate').addEventListener('submit', (event) => { event.preventDefault(); load($('ad-key').value.trim()); });
$('ad-search').addEventListener('input', draw);
$('ad-refresh').addEventListener('click', () => load(store.get()));
$('ad-export').addEventListener('click', async () => {
  const button = $('ad-export');
  button.disabled = true;
  button.textContent = 'Preparing…';
  try {
    const res = await fetch(`${API_BASE}/api/admin/export`, { headers: { 'X-Admin-Key': store.get() }, cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await res.blob()), download: `eklavya-data-${new Date().toISOString().slice(0, 10)}.json` });
    link.click();
    URL.revokeObjectURL(link.href);
  } catch {
    fail('The download failed. Try again.');
  }
  button.disabled = false;
  button.textContent = 'Download all data';
});
$('ad-close').addEventListener('click', () => { $('ad-detail').hidden = true; });
$('ad-lock').addEventListener('click', () => {
  store.set('');
  students = [];
  $('ad-detail').hidden = true;
  $('ad-key').value = '';
  $('ad-list-card').hidden = true;
  $('ad-count').hidden = true;
  $('ad-gate').hidden = false;
});

if (store.get()) load(store.get());
