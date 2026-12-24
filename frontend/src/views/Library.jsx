// Notes: add notes (upload, photo, link, sample syllabus, demo), search, and your topics grouped by the notes they came from.
import { useEffect, useRef, useState } from 'react';
import { actions, backend, notes, session, showView, store, uploads } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectCollapsedDocs, selectDashboard, selectLibrarySearch, selectSelectedTopicId } from '../../js/state/selectors.js';
import { Icon } from '../ui/Icon.jsx';
import { SubjectCards, SubjectPicker } from '../ui/SubjectCards.jsx';
import { TopicStart, useField } from '../ui/TopicStart.jsx';
import { showsSamples } from '../../js/lib/fields.js';

const CONFIRM_TIMEOUT_MS = 8000;
const KIND_ICON = { pdf: 'file-pdf', text: 'file-text', photo: 'image', link: 'globe', youtube: 'youtube-logo' };
const KIND_LABEL = { pdf: 'PDF', text: 'Text notes', photo: 'Photo of a page', link: 'Web page', youtube: 'YouTube video' };
const RING_R = 11;
const RING_C = 2 * Math.PI * RING_R;
const SAMPLE_SYLLABUS = 'Operating Systems Syllabus\n\nUnit 1\nProcesses\nThreads\nCPU Scheduling\nRound Robin\n\nUnit 2\nDeadlock\nSemaphores\n\nUnit 3\nPaging\nSegmentation\nThrashing\n';

/** Runs `task` while `busy` shows, so a button is disabled and relabelled for the duration. */
function useBusy() {
  const [busy, setBusy] = useState(null);
  const run = async (label, task) => { setBusy(label); try { await task(); } finally { setBusy(null); } };
  return [busy, run];
}

function TopicRow({ topic, weakest, selected, language }) {
  const { t } = useT();
  const percent = Math.round(topic.mastery_score);
  const shown = topic.started === false ? 0 : percent;
  const [drawn, setDrawn] = useState(0);
  useEffect(() => { const frame = requestAnimationFrame(() => setDrawn(shown)); return () => cancelAnimationFrame(frame); }, [shown]);   // animates the ring in
  return (
    <button className="topic-row" type="button" aria-current={selected ? 'true' : 'false'} onClick={() => notes.openTopic(topic.topic_id)}>
      <svg className="topic-ring" width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
        <circle className="topic-ring-track" cx="15" cy="15" r={RING_R} fill="none" strokeWidth="3.5" />
        <circle cx="15" cy="15" r={RING_R} fill="none" strokeWidth="3.5" strokeLinecap="round" transform="rotate(-90 15 15)"
          strokeDasharray={`${(RING_C * drawn) / 100} ${RING_C}`} className={drawn >= 60 ? 'ring-ok' : drawn >= 45 ? 'ring-warn' : 'ring-low'} />
      </svg>
      <span className="topic-name"><span className="topic-label">{topic.topic_name}</span><span className="tag-weak" hidden={!weakest}>{t('lib.weakest')}</span></span>
      <span className="topic-pct">{topic.started === false ? 'New' : `${percent}%`}</span>
    </button>
  );
}

/** One name with its Save button; a topic can also be removed (asked twice). */
function NameRow({ label, value, max, onSave, onRemove }) {
  const { t } = useT();
  const [name, setName] = useState(value);
  const [removing, setRemoving] = useState(false);
  useEffect(() => setName(value), [value]);
  const submit = (event) => { event.preventDefault(); if (name.trim() && name.trim() !== value) onSave(name); };
  return (
    <form className="name-row" onSubmit={submit}>
      <input className="field" aria-label={label} value={name} maxLength={max} onChange={(e) => setName(e.target.value)} />
      <button className="btn btn-secondary btn-sm" type="submit" disabled={!name.trim() || name.trim() === value}>{t('edit.save')}</button>
      {onRemove && !removing && <button className="btn btn-danger-quiet btn-sm" type="button" onClick={() => setRemoving(true)}>{t('lib.remove')}</button>}
      {removing && <div className="name-confirm"><p>{t('edit.removeTopic', { name: value })}</p>
        <button className="btn btn-danger btn-sm" type="button" onClick={onRemove}>{t('lib.yes')}</button>
        <button className="btn btn-secondary btn-sm" type="button" onClick={() => setRemoving(false)}>{t('lib.cancel')}</button></div>}
    </form>
  );
}

function Doc({ doc, matches, query, collapsed, weakestId, selectedTopicId }) {
  const { t } = useT();
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const timer = useRef(null);
  const yes = useRef(null);
  const removeButton = useRef(null);
  const ask = (on) => {   // confirmation inside the page: a browser pop-up can be blocked and look like a dead button
    setConfirming(on);
    clearTimeout(timer.current);
    if (on) timer.current = setTimeout(() => setConfirming(false), CONFIRM_TIMEOUT_MS);
  };
  useEffect(() => { if (confirming) yes.current?.focus(); }, [confirming]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const listId = `topics-${doc.id}`;
  return (
    <div className="doc">
      <div className="doc-head">
        <button className="doc-toggle" type="button" aria-controls={listId} aria-expanded={!collapsed} onClick={() => store.dispatch(actions.documentToggled(doc.id))}>
          <Icon name="caret-down" size={18} />
          <span className="kind-icon" aria-hidden="true" title={KIND_LABEL[doc.kind] ?? 'Notes'}><Icon name={KIND_ICON[doc.kind] ?? 'file-text'} size={18} /></span>
          <span className="doc-text"><span className="doc-name">{doc.name}</span>
            <span className="doc-count">{query ? t('lib.matches', { n: matches.length, total: doc.topics.length }) : t('lib.topics', { n: doc.topics.length })}</span></span>
        </button>
        <button className="btn btn-quiet btn-sm doc-edit" type="button" aria-expanded={editing} hidden={confirming} aria-label={t('edit.named', { name: doc.name })} onClick={() => setEditing(!editing)}>{t(editing ? 'edit.done' : 'edit.edit')}</button>
        <button ref={removeButton} className="btn btn-danger-quiet doc-remove" type="button" hidden={confirming} aria-label={t('lib.removeNamed', { name: doc.name })} onClick={() => ask(true)}>{t('lib.remove')}</button>
      </div>
      <div className="doc-confirm" role="group" hidden={!confirming}>
        <p>{t('lib.confirm', { name: doc.name })}</p>
        <div className="doc-confirm-actions">
          <button ref={yes} className="btn btn-danger" type="button" disabled={removing} onClick={() => { setRemoving(true); notes.removeDocument(doc.id); }}>{t('lib.yes')}</button>
          <button className="btn btn-secondary" type="button" disabled={removing} onClick={() => { ask(false); removeButton.current?.focus(); }}>{t('lib.cancel')}</button>
        </div>
      </div>
      {editing && (
        <div className="doc-editing">
          <NameRow label={t('edit.fileName')} value={doc.name} max={160} onSave={(name) => notes.change((api) => api.renameDocument(doc.id, name))} />
          {doc.topics.map((topic) => <NameRow key={topic.topic_id} label={t('edit.topicName')} value={topic.topic_name} max={120}
            onSave={(name) => notes.change((api) => api.renameTopic(topic.topic_id, name))} onRemove={() => notes.change((api) => api.removeTopic(topic.topic_id), topic.topic_id)} />)}
        </div>
      )}
      <div className="topic-list" id={listId} hidden={collapsed || editing}>
        {matches.map((topic) => <TopicRow key={topic.topic_id} topic={topic} weakest={topic.topic_id === weakestId && topic.started !== false} selected={topic.topic_id === selectedTopicId} />)}
      </div>
    </div>
  );
}

/** "Your notes": topics grouped by document. Search, fold a group, open a topic, remove a document. */
function LibraryList() {
  const { t } = useT();
  const dashboard = useSelector(selectDashboard);
  const search = useSelector(selectLibrarySearch);
  const collapsedDocs = useSelector(selectCollapsedDocs);
  const selectedTopicId = useSelector(selectSelectedTopicId);
  const query = search.trim().toLowerCase();
  if (!dashboard) return <div id="libraryList" className="library-list"><p className="empty">{t('lib.loading')}</p></div>;
  if (!dashboard.mastery.length) {
    return <div id="libraryList" className="library-list"><div className="empty-state"><strong>{t('lib.noneTitle')}</strong><p>{t('lib.noneBody')}</p></div></div>;
  }
  const weakestId = dashboard.weak_topics[0]?.topic_id;
  const byDocument = new Map();
  for (const topic of dashboard.mastery) {
    if (!byDocument.has(topic.document_id)) byDocument.set(topic.document_id, { id: topic.document_id, name: topic.document, kind: topic.source_kind ?? 'text', topics: [] });
    byDocument.get(topic.document_id).topics.push(topic);
  }
  const groups = [...byDocument.values()].map((doc) => ({ doc, matches: query ? doc.topics.filter((tp) => tp.topic_name.toLowerCase().includes(query)) : doc.topics })).filter((g) => g.matches.length);
  return (
    <div id="libraryList" className="library-list">
      {groups.length === 0
        ? <p className="empty">{t('lib.noMatch', { query: search.trim() })}</p>
        : groups.map(({ doc, matches }) => (
          <Doc key={doc.id} doc={doc} matches={matches} query={query} collapsed={!query && Boolean(collapsedDocs[doc.id])} weakestId={weakestId} selectedTopicId={selectedTopicId} />
        ))}
    </div>
  );
}

/** "Add from a link": notes from a YouTube video or a web article. */
function LinkImport({ subjectId }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState('');
  const input = useRef(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  const submit = async (event) => {
    event.preventDefault();
    const value = url.trim();
    if (!value) return;
    setBusy(true);
    const added = await notes.importLink(value, subjectId);
    setBusy(false);
    if (added) { setOpen(false); setUrl(''); }   // on failure the link stays so a typo can be fixed
  };
  return (
    <div id="linkImport" className="link-import">
      <button className="btn btn-quiet link-toggle" type="button" aria-expanded={open} aria-controls="link-form" onClick={() => setOpen(!open)}><Icon name="link" size={18} />Add from a link</button>
      {open && (
        <form id="link-form" className="link-form" onSubmit={submit}>
          <label className="visually-hidden" htmlFor="link-url">Link to a YouTube video or a web article</label>
          <input ref={input} id="link-url" className="field" type="url" inputMode="url" autoComplete="off" required placeholder="YouTube video or article link" value={url} disabled={busy} onChange={(event) => setUrl(event.target.value)} />
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Reading…' : 'Add'}</button>
          <p className="hint">{busy ? 'Eklavya is reading it. A video can take up to a minute.' : 'A public YouTube video, or an article or blog post.'}</p>
        </form>
      )}
    </div>
  );
}

/** Notes pasted as text (a chat message, a copied web page): a box that opens on demand. */
function PasteNotes({ subjectId }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  const submit = async (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const added = await notes.pasteText(text, subjectId);
    setBusy(false);
    if (added) { setOpen(false); setText(''); }   // on failure the text stays so nothing typed is lost
  };
  return (
    <div id="pasteNotes" className="link-import">
      <button className="btn btn-quiet link-toggle" type="button" aria-expanded={open} aria-controls="paste-form" onClick={() => setOpen(!open)}><Icon name="notebook" size={18} />Paste text</button>
      {open && (
        <form id="paste-form" className="link-form paste-form" onSubmit={submit}>
          <label className="visually-hidden" htmlFor="paste-text">Paste your notes</label>
          <textarea ref={box} id="paste-text" className="field" rows={6} maxLength={400000} required placeholder="Paste your notes or a syllabus here" value={text} disabled={busy} onChange={(event) => setText(event.target.value)} />
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Reading…' : 'Add'}</button>
        </form>
      )}
    </div>
  );
}

export default function Library() {
  const { t } = useT();
  const search = useSelector(selectLibrarySearch);
  const samples = showsSamples(useField());
  const [busy, run] = useBusy();
  const [dragging, setDragging] = useState(false);
  const [ready, setReady] = useState(null);   // {topic, name}: the first topic found in the last upload
  const file = useRef(null);
  const camera = useRef(null);
  const dashboard = useSelector(selectDashboard);
  const [overview, setOverview] = useState(null);   // the subjects, their units and exam dates
  const [subjectId, setSubjectId] = useState(null);   // the subject the next upload joins (none: a new one)
  useEffect(() => { backend.subjects().then(setOverview).catch(() => {}); }, [dashboard]);   // a new or removed file changes the subjects
  useEffect(() => { if (subjectId && !overview?.subjects.some((s) => s.id === subjectId)) setSubjectId(null); }, [overview, subjectId]);

  useEffect(() => {
    uploads.listener = (result, name) => setReady(result.topics_found?.[0] ? { topic: result.topics_found[0], name, notices: result.notices ?? [] } : null);
    return () => { uploads.listener = null; };
  }, []);

  const uploadAll = (files) => run(files.length > 1 ? `Reading ${files.length} files…` : files[0]?.type.startsWith('image/') ? 'Reading the photo…' : 'Reading notes…', async () => {
    for (const f of files) await notes.uploadFile(f, subjectId);   // one after the other: one failing must not stop the rest
  });
  const lesson = () => { const { topic } = ready; setReady(null); showView('study'); notes.openTopic(topic.id); session.start('learn', topic.id); };
  const lock = busy !== null;

  return (
    <section id="panel-library" className="panel" role="tabpanel" aria-labelledby="tab-library">
      <div>
        <p className="mono">{t('pg.knowledge')}</p>
        <h1 className="page-title"><span>{t('pg.libraryTitle')}</span><em>{t('punct.stop')}</em></h1>
        <p className="lead">{t('notes.lead')}</p>
      </div>
      <SubjectPicker overview={overview} value={subjectId} onChange={setSubjectId} />
      <div className={`drop${dragging ? ' dragging' : ''}`} id="drop"
        onDragEnter={(e) => { e.preventDefault(); setDragging(true); }} onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={(e) => { e.preventDefault(); setDragging(false); }}
        onDrop={(e) => { e.preventDefault(); setDragging(false); uploadAll([...e.dataTransfer.files]); }}>
        <div><b>{t('notes.dropTitle')}</b><p>{t('notes.hint')}</p></div>
        <div className="drop-acts">
          <button id="btnUpload" className="btn btn-primary" type="button" disabled={lock} onClick={() => file.current.click()}>
            {busy && busy !== 'Loading…' ? busy : <><Icon name="upload-simple" size={18} /><span>{t('notes.upload')}</span></>}
          </button>
          <button id="btnSnap" className="btn btn-secondary" type="button" disabled={lock} onClick={() => camera.current.click()}>Snap a page of notes</button>
          {samples && <button id="btnSample" className="btn btn-secondary" type="button" disabled={lock}
            onClick={() => run('sample', () => notes.uploadFile(new File([SAMPLE_SYLLABUS], 'Sample OS syllabus.txt', { type: 'text/plain' }), subjectId))}>
            {busy === 'sample' ? 'Reading the syllabus…' : 'Try a sample syllabus'}
          </button>}
          {samples && <button id="btnDemo" className="btn btn-secondary" type="button" disabled={lock} onClick={() => run('Loading…', () => notes.loadDemo())}>
            {busy === 'Loading…' ? 'Loading…' : t('notes.demo')}
          </button>}
        </div>
        <input ref={camera} id="fileCam" type="file" accept="image/*" capture="environment" hidden aria-label="Take a photo of a page of your notes"
          onChange={(e) => { const [picked] = e.target.files; e.target.value = ''; if (picked) uploadAll([picked]); }} />
        <input ref={file} id="file" type="file" accept=".pdf,.pptx,.docx,.txt,.md,.png,.jpg,.jpeg,.webp,.heic,image/*" multiple hidden aria-label="Choose PDFs, PowerPoint or Word files, text files or photos of your notes"
          onChange={(e) => { const picked = [...e.target.files]; e.target.value = ''; if (picked.length) uploadAll(picked); }} />
      </div>
      <div id="afterUpload" className="after-upload" role="status" hidden={!ready}>
        {ready && <><span><b>{ready.topic.topic_name}</b><small>{` is ready from ${ready.name}`}</small></span>
          <button className="btn btn-primary btn-sm" type="button" onClick={lesson}>Start a voice lesson ↗</button>
          {ready.notices.map((note) => <small key={note} className="after-note">{note}</small>)}</>}
      </div>
      <TopicStart subjectId={subjectId} />
      <div className="notes-tools">
        <LinkImport subjectId={subjectId} />
        <PasteNotes subjectId={subjectId} />
        <div className="search">
          <Icon name="magnifying-glass" size={18} />
          <label className="visually-hidden" htmlFor="librarySearch">{t('notes.search')}</label>
          <input id="librarySearch" className="field" type="search" placeholder={t('notes.search')} autoComplete="off" value={search}
            onChange={(event) => store.dispatch(actions.librarySearched(event.target.value))} />
        </div>
      </div>
      <SubjectCards overview={overview} setOverview={setOverview} />
      <h2 className="section-title">{t('subj.lib')}</h2>
      <div className="docs-wrap"><LibraryList /></div>
    </section>
  );
}
