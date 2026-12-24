// Ask Eklavya: a typed question answered from your notes, with the passages used, how well they match and how many were searched.
// Every question is saved as a "doubt" that can be searched, asked again and deleted.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { backend, bus, sound } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectDashboard } from '../../js/state/selectors.js';
import { bestSentences } from '../../js/lib/highlight.js';
import { groupSubjects } from '../../js/lib/subjects.js';
import { plural, shortDate } from '../../js/lib/format.js';
import { createDictation } from '../../js/lib/dictation.js';
import { isGeneral, matchLabel } from '../../js/lib/match-label.js';
import { reveal } from '../../js/lib/reveal.js';
import { ASK_MAX, charCount } from '../../js/lib/char-count.js';
import { Icon } from '../ui/Icon.jsx';
import { Markdown } from '../ui/Markdown.jsx';
import { CareBody } from '../ui/CareCard.jsx';
import { shrinkPhoto } from '../../js/services/photo.js';

const KIND_ICON = { pdf: 'file-pdf', text: 'file-text', photo: 'image', link: 'globe', youtube: 'youtube-logo' };
const DOUBTS_SHOWN = 5;
const thread = [];   // this visit's questions and answers, newest first: kept when the screen is left and reopened

function Answer({ item, onFollow }) {
  const { t, language } = useT();
  const [shown, setShown] = useState(false);
  if (item.care) return <div className="answer"><CareBody card={item.care} /></div>;
  const hidden = Boolean(item.hint) && !shown;   // an exercise: the nudge first, the solution on a tap
  if (item.pending) return <div className="answer"><p className="mono">{item.question}</p><p className="ask-wait" role="status">{t('ask.looking')}</p></div>;
  if (item.error) return <div className="answer"><p className="mono">{item.question}</p><p className="auth-error" role="alert">{item.error}</p></div>;
  const { text, tone, tip } = matchLabel(item.match, language);
  return (
    <div className="answer" role="article" aria-label={`Answer to: ${item.question}`} tabIndex={-1}>
      <div className="ahead"><span className={`strength${tone}`} title={tip} tabIndex={0}>{text}</span><span className="mono">{t('ask.searched', { n: item.searched ?? 0, ms: item.ms ?? 0 })}</span></div>
      <p className="mono">{item.question}</p>
      {item.hint && <div className="ask-hint"><b>{t('ask.tryFirst')}</b><Markdown className="md" text={item.hint} /></div>}
      {hidden ? <button className="btn btn-secondary" type="button" onClick={() => setShown(true)}>{t('ask.showAnswer')}</button> : <Markdown className="md" text={item.answer} />}
      {item.from_syllabus && <p className="hint ask-note">Your notes only list this topic, so this explanation is from general knowledge. The passage below is where your syllabus names it.</p>}
      {item.fallback && <p className="hint ask-note">Answered from your notes only: the AI helper was busy, so this is the closest passage of your notes.</p>}
      {item.follow_up_question && <button className="chip-action" type="button" onClick={() => onFollow(item.follow_up_question)}>{item.follow_up_question}</button>}
      {!isGeneral(item) && (item.sources ?? []).map((source, i) => (
        <div className="passage" key={i}>
          <Markdown as="p" className="md-passage" inline terms={item.terms} text={bestSentences(source.text, item.terms, 3)} />
          <span className="mono">{`${source.document} · ${source.heading || source.topic}${source.page ? ` · ${t('ask.page', { n: source.page })}` : ''}`}</span>
        </div>
      ))}
      <button className="linkbtn listen-btn" type="button" onClick={() => sound.speak(item.answer, language === 'hindi' ? 'hi-IN' : 'en-IN', { force: true })}><Icon name="speaker-high" size={16} />{t('ask.listen')}</button>
    </div>
  );
}

export default function Ask() {
  const { t, language } = useT();
  const dashboard = useSelector(selectDashboard);
  const topics = dashboard?.mastery ?? [];
  const [, setVersion] = useState(0);
  const redraw = () => setVersion((v) => v + 1);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const [query, setQuery] = useState('');
  const [doubts, setDoubts] = useState({ doubts: [], total: 0 });
  const [showAll, setShowAll] = useState(false);
  const busyRef = useRef(false);
  const input = useRef(null);
  const answers = useRef(null);
  const languageRef = useRef(language);
  const [scope, setScope] = useState('');   // '' = all my notes, else one subject's id
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  languageRef.current = language;

  const dictation = useMemo(() => createDictation({
    getLanguage: () => languageRef.current,
    onText: setDraft,
    onState: (state, code) => {
      setListening(state === 'listening');
      if (state === 'error') setError(code === 'not-allowed' ? 'Allow the microphone to speak your question.' : code === 'no-speech' ? 'I did not hear anything. Try again.' : '');
    },
  }), []);
  useEffect(() => () => dictation.stop(), [dictation]);

  const load = useCallback(async (q) => { try { setDoubts(await backend.doubts(q)); } catch { /* keeps the last list */ } }, []);
  useEffect(() => { const timer = setTimeout(() => load(query), query ? 250 : 0); return () => clearTimeout(timer); }, [query, load]);

  const fill = (text) => { setDraft(text); input.current?.focus(); };
  const camera = useRef(null);
  const run = async (question, send) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setDraft(''); setError('');
    const entry = { question, pending: true };
    thread.unshift(entry); redraw();
    try {
      const out = await (send ? send() : backend.ask(question, languageRef.current, scopeRef.current ? Number(scopeRef.current) : null));
      Object.assign(entry, out, { pending: false, question: out.asked ?? question });
    }
    catch (failure) { Object.assign(entry, { pending: false, error: failure.message }); }
    busyRef.current = false; setBusy(false); redraw();
    load(query);
    requestAnimationFrame(() => reveal(answers.current?.querySelector('.answer')));   // the newest answer is scrolled to and focused
  };
  useEffect(() => {   // a saved doubt picked in the search box: show it in the list below
    const show = () => { if (!bus.doubtQuery) return; setQuery(bus.doubtQuery); bus.doubtQuery = null; setTimeout(() => document.getElementById('h-doubts')?.scrollIntoView({ block: 'start' }), 300); };
    show();
    document.addEventListener('eklavya:find-doubt', show);
    return () => document.removeEventListener('eklavya:find-doubt', show);
  }, []);
  useEffect(() => { if (bus.askQuestion) { const q = bus.askQuestion; bus.askQuestion = null; run(q); } }, []);

  const photo = (file) => {
    if (!file) return;
    const typed = draft.trim();
    run(typed || t('ask.photoQuestion'), async () => {
      const small = await shrinkPhoto(file);
      return backend.askPhoto(await (await fetch(small.previewUrl)).blob(), typed, languageRef.current);
    });
  };

  const submit = (event) => {
    event.preventDefault();
    dictation.stop();
    const question = draft.trim();
    if (!question) { setError(t('ask.empty')); input.current.focus(); return; }
    if (question.length > ASK_MAX) { setError(t('ask.tooLong', { max: ASK_MAX.toLocaleString('en-IN') })); input.current.focus(); return; }
    run(question);
  };

  const names = topics.slice(0, 3).map((tp) => tp.topic_name);
  const examples = [...(names.length ? names.map((n) => [`Explain ${n}`, `Explain ${n} in simple words.`]) : [['Explain a topic', 'Explain this topic in simple words.']]),
    ['In Hinglish', 'Isko simple words mein samjhao.'], ['What should I revise?', 'What should I revise first?']];
  const count = charCount(draft.length);

  // the same question asked again is one row ("×6", latest date); newest first
  const grouped = new Map();
  for (const d of [...doubts.doubts].sort((a, b) => (b.id ?? 0) - (a.id ?? 0))) {
    const key = String(d.question).trim().toLowerCase().replace(/\s+/g, ' ');
    grouped.set(key, [...(grouped.get(key) ?? []), d]);
  }
  const entries = [...grouped.values()].map((list) => ({ latest: list[0], count: list.length, ids: list.map((d) => d.id) }));
  const subjects = groupSubjects(topics);
  const recent = [...new Set(doubts.doubts.map((d) => d.question))].slice(0, 5);

  const remove = async (ids) => { for (const id of ids) await backend.deleteDoubt(id); load(query); };
  const clearAll = async () => { if (confirm('Delete all your saved doubts?')) { await backend.clearDoubts(); load(query); } };

  return (
    <section id="panel-ask" className="panel" role="tabpanel" aria-labelledby="tab-ask">
      <div><p className="mono">{t('pg.noGuess')}</p><h1 className="page-title"><span>{t('pg.askTitle')}</span><em>{t('punct.stop')}</em></h1><p className="lead">{t('pg.askLead')}</p></div>
      <div className="askgrid">
        <div style={{ minWidth: 0 }}>
          <div id="askChat" className="ask">
            <div className="askcard">
              <span className="mono">{t('ask.lang')}</span>
              <h2>{t('ask.heading1')}<br />{t('ask.heading2')}</h2>
              <p>{t('ask.searches')}</p>
              <div className="chips">{examples.map(([label, text]) => <button key={label} type="button" onClick={() => run(text)}>{label}</button>)}</div>
            </div>
            {subjects.filter((s) => s.subjectId).length > 1 && (
              <label className="ask-scope"><span>{t('ask.scope')}</span>
                <select className="field" value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="">{t('ask.scopeAll')}</option>
                  {subjects.filter((s) => s.subjectId).map((s) => <option key={s.id} value={s.subjectId}>{s.name}</option>)}
                </select>
              </label>)}
            <form className="askbox" id="askForm" onSubmit={submit}>
              <textarea ref={input} id="ask-input" placeholder={t('ask.placeholder')} aria-label={t('ask.label')} aria-describedby="ask-count" disabled={busy} value={draft}
                onChange={(e) => { setDraft(e.target.value); setError(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form.requestSubmit(); }} />
              <div className="cbot">
                <small>{t('ask.hint')}</small>
                <small id="ask-count" className={`ask-count${count.over ? ' over' : ''}`} aria-live="polite" hidden={!count.show}>{count.text}</small>
                <div className="cact">
                  {dictation.available() && <button id="ask-mic" className={`btn btn-secondary ask-mic${listening ? ' on' : ''}`} type="button" aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Speak your question'} disabled={busy}
                    onClick={() => (dictation.listening() ? dictation.stop() : dictation.start(draft))}><Icon name="microphone" size={20} /></button>}
                  <button className="btn btn-secondary ask-mic" type="button" aria-label={t('ask.photo')} title={t('ask.photo')} disabled={busy} onClick={() => camera.current.click()}><Icon name="image" size={20} /></button>
                  <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label={t('ask.photo')} onChange={(e) => { const [file] = e.target.files; e.target.value = ''; photo(file); }} />
                  <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? t('ask.asking') : t('ask.send')}</button>
                </div>
              </div>
            </form>
            <p className="err" role="alert">{error}</p>
            <div id="answer" aria-live="polite" ref={answers}>{thread.map((item, i) => <Answer key={thread.length - i} item={item} onFollow={fill} />)}</div>
          </div>
        </div>
        <aside className="card" style={{ alignSelf: 'start' }}>
          <span className="mono">{t('pg.sources')}</span>
          <h3 className="serif-sm" style={{ margin: '6px 0 10px' }}>{t('pg.canUse')}</h3>
          <div id="srcList">
            {subjects.length === 0 && <p className="hint">Add notes and they are listed here.</p>}
            {subjects.slice(0, 6).map((s) => <div className="src" key={s.id}><span className="srcbadge" title={s.kind}><Icon name={KIND_ICON[s.kind] ?? 'file-text'} size={18} /></span><span><b>{s.name}</b><small>{`${s.topics} topic${s.topics === 1 ? '' : 's'}`}</small></span></div>)}
            {subjects.length > 6 && <p className="hint">{`and ${subjects.length - 6} more in My notes`}</p>}
          </div>
          {recent.length > 0 && <div id="recentWrap"><span className="mono" style={{ display: 'block', marginTop: 16 }}>{t('pg.recent')}</span><div className="recent" id="recentDoubts">{recent.map((q) => <button key={q} type="button" onClick={() => run(q)}>{q}</button>)}</div></div>}
        </aside>
      </div>
      <section className="block" aria-labelledby="h-doubts">
        <h3 id="h-doubts">{t('pg.doubts')}</h3>
        <div id="doubts" className="doubts">
          {doubts.total > 0 && <input id="doubt-search" className="field" type="search" autoComplete="off" placeholder="Search your doubts" value={query} onChange={(e) => setQuery(e.target.value)} />}
          {entries.length === 0 && <p className="empty">{doubts.total ? `No doubts match "${query}".` : 'Nothing yet. Ask your first question above.'}</p>}
          {entries.length > 0 && (
            <div className="list">
              {(showAll ? entries : entries.slice(0, DOUBTS_SHOWN)).map(({ latest, count: times, ids }) => (
                <details className="doubt" key={latest.id}>
                  <summary><span className="doubt-q">{latest.question}</span>{times > 1 && <span className="meta-chip" title={`Asked ${times} times`}>{`×${times}`}</span>}<span className="hint">{shortDate(latest.created_at)}</span></summary>
                  <Markdown className="md" text={latest.answer} />
                  {latest.topic && latest.grounded && <span className="meta-chip">{latest.topic}</span>}
                  <button className="btn btn-danger-quiet btn-sm" type="button" aria-label={`Delete the doubt: ${latest.question}`} onClick={() => remove(ids)}>{times > 1 ? `Delete all ${times}` : 'Delete'}</button>
                </details>
              ))}
            </div>
          )}
          {entries.length > DOUBTS_SHOWN && <button className="btn btn-quiet btn-sm" type="button" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${plural(entries.length, 'doubt')}`}</button>}
          {doubts.total > 0 && <button className="btn btn-quiet btn-sm" type="button" onClick={clearAll}>Delete all doubts</button>}
        </div>
      </section>
    </section>
  );
}
