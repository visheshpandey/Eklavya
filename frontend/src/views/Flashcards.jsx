// Flashcards: one review session, one card at a time (flip, then rate Again / Hard / Got it), a mock round over every card, and your decks.
// The schedule lives on the server.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { bus, home, notifier, showView, sound, store } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectDashboard, selectFlashcards, selectSelectedTopicId, selectToday } from '../../js/state/selectors.js';
import { dueCount } from '../../js/lib/cards.js';
import { flashcardKey, isEditable } from '../../js/lib/shortcut-guard.js';
import { CIRCUMFERENCE, ringColor } from '../../js/lib/ring.js';
import { comesBack } from '../../js/lib/leitner.js';
import { BOXES_HELP } from '../../js/lib/progress-text.js';
import { Icon } from '../ui/Icon.jsx';
import { Markdown } from '../ui/Markdown.jsx';
import { useShelf, useSwipe } from '../motion.js';

const pad = (n) => String(n).padStart(2, '0');
const shuffled = (list) => [...list].map((item) => [Math.random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
const COMBO_EVERY = 10;
const nextBox = (box, value) => (value === 'known' ? Math.min(box + 1, 5) : value === 'hard' ? Math.max(box - 1, 0) : 0);
const blank = (size = 0) => ({ size, done: 0, rated: 0, got: 0, hard: 0, again: 0, mistakes: [] });
const announce = (detail) => {   // the 3D shelf of boxes (motion layer) listens for these
  if (detail.type === 'counts') globalThis.eklavyaBoxes = detail.boxes;
  document.dispatchEvent(new CustomEvent('eklavya:cards', { detail }));
};

function Summary({ summary, mock, boxes, onMistakes, onDone }) {
  const rated = summary.got + summary.hard + summary.again;
  const accuracy = rated ? Math.round(((summary.got + summary.hard * 0.5) / rated) * 100) : 0;
  const c = CIRCUMFERENCE.toFixed(2);
  useEffect(() => { document.dispatchEvent(new CustomEvent('eklavya:celebrate', { detail: { near: '#fcReview' } })); }, []);
  return (
    <div className="fc-summary">
      <span className="mono">{mock ? 'Round complete' : 'Session complete'}</span>
      <h3 className="serif-sm">{`${summary.size} card${summary.size === 1 ? '' : 's'} reviewed.`}</h3>
      <div className="mring">
        <svg viewBox="0 0 120 120" className="mring-svg" role="img" aria-label={`Accuracy ${accuracy}%`}>
          <circle className="bg" cx="60" cy="60" r="44" fill="none" strokeWidth="9" />
          <circle className="fg" cx="60" cy="60" r="44" fill="none" strokeWidth="9" strokeLinecap="round" transform="rotate(-90 60 60)"
            style={{ stroke: ringColor(accuracy), strokeDasharray: c, strokeDashoffset: (CIRCUMFERENCE * (1 - accuracy / 100)).toFixed(2) }} />
          <text className="mring-num" x="60" y="64" textAnchor="middle">{`${accuracy}%`}</text>
          <text className="mring-cap" x="60" y="82" textAnchor="middle">ACCURACY</text>
        </svg>
      </div>
      <p className="hint">{`${summary.got} got it · ${summary.hard} hard · ${summary.again} again`}</p>
      {mock ? <p className="hint">A practice round: your schedule is untouched.</p> : <p className="fc-tomorrow">{`Come back tomorrow: ${boxes[1]} due`}</p>}
      <div className="fc-summary-acts">
        {summary.mistakes.length > 0 && <button className="btn btn-secondary" type="button" onClick={onMistakes}>{`Review mistakes (${summary.mistakes.length})`}</button>}
        <button className="btn btn-primary" type="button" onClick={onDone}>Done</button>
      </div>
      <p className="visually-hidden" role="status">{`Session complete. ${summary.size} cards, ${accuracy} percent.`}</p>
    </div>
  );
}

function Review({ onNeedNotes }) {
  const { t } = useT();
  const due = useSelector(dueCount);
  const counted = useSelector(selectToday);   // no Today data yet (offline): count the cards in hand instead of showing 0
  const [s, set] = useReducer((state, patch) => ({ ...state, ...(typeof patch === 'function' ? patch(state) : patch) }), {
    queue: [], flipped: false, mock: false, total: 0, loading: true, summary: null, session: blank(), boxes: [0, 0, 0, 0, 0, 0], live: '', combo: '',
  });
  const latest = useRef(s);
  latest.current = s;
  const busy = useRef(false);

  const begin = (cards) => ({ queue: cards, session: blank(cards.length), flipped: false, summary: null, live: '' });

  const refresh = useCallback(async () => {
    if (latest.current.mock && !latest.current.summary) return;
    set({ loading: true });
    const [dueCards, all] = await Promise.all([home.dueCards(), home.allCards()]);
    const boxes = [0, 1, 2, 3, 4, 5].map((box) => all.filter((c) => Math.min(5, c.box ?? 0) === box).length);
    announce({ type: 'counts', boxes });
    set({ ...begin(dueCards), total: all.length, boxes, loading: false });
  }, []);

  const startMock = useCallback(async () => {
    bus.mockRound = false;
    set({ loading: true });
    const all = shuffled(await home.allCards());
    set({ ...begin(all), total: all.length, mock: true, loading: false });
  }, []);

  useEffect(() => {
    if (bus.mockRound) { bus.mockRound = false; startMock(); } else refresh();
    document.addEventListener('eklavya:mock-round', startMock);
    const reset = () => { set({ mock: false, summary: null }); refresh(); };
    document.addEventListener('eklavya:deck-reset', reset);
    const changed = () => { refresh(); };   // a card was written, fixed or deleted in the decks below
    document.addEventListener('eklavya:deck-changed', changed);
    return () => { document.removeEventListener('eklavya:mock-round', startMock); document.removeEventListener('eklavya:deck-reset', reset); document.removeEventListener('eklavya:deck-changed', changed); };
  }, [refresh, startMock]);

  const card = s.queue[0] ?? null;
  const flip = () => {
    if (!latest.current.queue[0] || latest.current.summary) return;
    sound.pageTurn();
    set((state) => ({ flipped: !state.flipped }));
  };

  const rate = async (value) => {
    const { queue, flipped, mock, boxes, session } = latest.current;
    const current = queue[0];
    if (!current || !flipped || busy.current) return;
    busy.current = true;
    const from = Math.min(5, current.box ?? 0);
    const to = nextBox(from, value);
    announce({ type: 'rate', from, to, value });
    let leaves = value === 'known';   // a card that is not done for today goes to the back of the deck
    let nextBoxes = boxes;
    if (!mock) {
      nextBoxes = boxes.map((n, i) => n - (i === from ? 1 : 0) + (i === to ? 1 : 0));
      setTimeout(() => announce({ type: 'counts', boxes: nextBoxes }), 1000);
      current.box = to;
      const result = await home.rateCard(current.id, value === 'known', value === 'hard');
      const today = selectToday(store.getState())?.date ?? new Date().toISOString().slice(0, 10);
      if (result?.due_on && result.due_on > today) leaves = true;   // the server pushed it to a later day
    }
    const next = { ...session, rated: session.rated + 1, [value === 'known' ? 'got' : value]: session[value === 'known' ? 'got' : value] + 1 };
    if (value !== 'known') next.mistakes = [...session.mistakes, current];
    const rest = queue.slice(1);
    if (leaves) next.done = session.done + 1; else rest.push(current);
    sound.pageTurn();
    const patch = { queue: rest, session: next, boxes: nextBoxes, flipped: false,
      live: `${value === 'known' ? 'Got it' : value === 'hard' ? 'Hard' : 'Again'}. Comes back ${comesBack(from, value)}.`,
      combo: next.rated % COMBO_EVERY === 0 ? `${next.rated} cards in a row. Nice rhythm.` : '' };
    if (!rest.length) patch.summary = { ...next, mistakes: [...new Map(next.mistakes.map((c) => [c.id, c])).values()] };
    busy.current = false;
    set(patch);
    if (patch.combo) setTimeout(() => set({ combo: '' }), 2400);
  };

  useEffect(() => {
    const onKey = (event) => {
      const state = latest.current;
      const control = (target) => target instanceof Element && Boolean(target.closest('a, button:not([role="tab"])'));
      const action = flashcardKey(event, { view: store.getState().ui.view, editable: isEditable(event.target) || isEditable(document.activeElement),
        onControl: control(event.target) || control(document.activeElement),
        dialogOpen: Boolean(document.querySelector('dialog[open]')), flipped: state.flipped, summary: state.summary });
      if (!action) return;
      event.preventDefault();
      if (action === 'flip') flip(); else rate(action);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const reviewMistakes = () => set({ mock: true, ...begin(shuffled(latest.current.summary.mistakes)) });
  const finish = async () => { set({ summary: null, mock: false }); latest.current = { ...latest.current, summary: null, mock: false }; await refresh(); };

  if (s.loading) {
    return <div className="fc-skeleton" role="status" aria-label="Loading your deck"><span className="skeleton sk-pill" /><span className="skeleton sk-card" /><span className="skeleton sk-line" /></div>;
  }
  if (s.summary) return <Summary summary={s.summary} mock={s.mock} boxes={s.boxes} onMistakes={reviewMistakes} onDone={finish} />;
  if (!card) {
    return (
      <div className="card3-empty">
        <h3 className="serif-sm">{s.total ? 'All caught up.' : 'No cards yet.'}</h3>
        <p className="hint">{s.total ? "Come back tomorrow, start a mock round to practise everything, or reset today's deck from the ⋯ menu." : 'Make cards from your notes, and they will appear here for review.'}</p>
        <button className="btn btn-primary" type="button" onClick={onNeedNotes}>Make cards from your notes</button>
      </div>
    );
  }

  const long = (text) => (text.length > 90 ? ' long' : '');
  const position = Math.min(s.session.done + 1, s.session.size);
  const behind = Math.min(3, s.queue.length - 1);
  const rateButton = (value, label, key) => (
    <button type="button" data-rate={value} data-tone={value} disabled={!s.flipped} aria-keyshortcuts={key} onClick={() => rate(value)}>
      <b>{label}</b><small className="mono">{comesBack(card.box, value)}</small><kbd>{key}</kbd>
    </button>
  );
  return (
    <>
      <div className="fc-head">
        <span className="chip-static">{card.topic}</span>
        <span className="mono tnum">{`${pad(position)} / ${pad(s.session.size)}`}</span>
        <span className="duepill" role="status"><b>{String(s.mock || !counted ? s.queue.length : due)}</b>{s.mock ? ' left in this round' : ' due today'}</span>
      </div>
      <div className="fc-progress" role="progressbar" aria-valuemin="0" aria-valuemax={s.session.size} aria-valuenow={s.session.done} aria-label="Session progress">
        <span style={{ width: `${Math.round((s.session.done / Math.max(1, s.session.size)) * 100)}%` }} />
      </div>
      <div className="fcstage">
        {Array.from({ length: behind }, (_, i) => <span key={i} className="deckback" style={{ '--i': behind - i }} aria-hidden="true" />)}
        <div className="fc-float"><div className="flip">
          <button className={`card3${s.flipped ? ' flipped' : ''}`} type="button" id="fcard" onClick={flip}
            aria-label={s.flipped ? 'Showing the answer. Flip back.' : 'Flip the card to see the answer'}>
            <span className="face"><span className="mono">{card.source === 'mistake' ? 'From a mistake' : card.source === 'own' ? t('card.yours') : 'Question'}</span><Markdown as="span" inline className={`q${long(card.front)}`} text={card.front} /><span className="mono">Space or click to flip</span></span>
            <span className="face back"><span className="mono">Answer</span><Markdown as="span" inline className={`q${long(card.back)}`} text={card.back} /><span className="mono">Rate it with 1, 2 or 3</span></span>
          </button>
        </div></div>
      </div>
      <div className="fc-tools">
        <button className="btn btn-secondary btn-sm" type="button" aria-label="Read the question aloud"
          onClick={() => sound.speak(s.flipped ? card.back : card.front, store.getState().ui.language === 'hindi' ? 'hi-IN' : 'en-IN')}><Icon name="speaker-high" size={16} />Listen</button>
        {s.mock && <button className="linkbtn" type="button" onClick={finish}>End round</button>}
        <span className="hint">{s.flipped ? 'Swipe right: got it · left: again · up: hard' : 'Think of the answer first, then flip'}</span>
      </div>
      <div className="fc-rate" data-show={s.flipped ? '1' : undefined} role="group" aria-label="How did that feel?">
        {rateButton('again', 'Again', '1')}{rateButton('hard', 'Hard', '2')}{rateButton('known', 'Got it', '3')}
      </div>
      {s.combo && <p className="fc-combo" role="status">{s.combo}</p>}
      <p id="fcLive" className="visually-hidden" role="status" aria-live="polite">{s.live || `Card ${position} of ${s.session.size}`}</p>
    </>
  );
}

/** Write a new card, or fix one. */
function CardForm({ card, onSave, onCancel }) {
  const { t } = useT();
  const [front, setFront] = useState(card?.front ?? '');
  const [back, setBack] = useState(card?.back ?? '');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (!front.trim() || !back.trim()) return;
    setBusy(true);
    const saved = await onSave(front, back);
    setBusy(false);
    if (saved && !card) { setFront(''); setBack(''); }   // ready for the next card
  };
  return (
    <form className="card-form" onSubmit={submit}>
      <label className="auth-field"><span>{t('card.front')}</span><textarea className="field" rows={2} maxLength={300} required value={front} onChange={(e) => setFront(e.target.value)} /></label>
      <label className="auth-field"><span>{t('card.back')}</span><textarea className="field" rows={3} maxLength={300} required value={back} onChange={(e) => setBack(e.target.value)} /></label>
      <div className="card-row-acts">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{t('edit.save')}</button>
        {onCancel && <button className="btn btn-secondary btn-sm" type="button" onClick={onCancel}>{t('lib.cancel')}</button>}
      </div>
    </form>
  );
}

function CardRow({ card, onSave, onDelete }) {
  const { t } = useT();
  const [mode, setMode] = useState(null);   // null, 'edit' or 'delete'
  if (mode === 'edit') return <li className="card-row"><CardForm card={card} onCancel={() => setMode(null)} onSave={async (front, back) => { const ok = await onSave(front, back); if (ok) setMode(null); return ok; }} /></li>;
  return (
    <li className="card-row">
      <div className="card-row-text"><strong>{card.front}</strong><span>{card.back}</span></div>
      <div className="card-row-acts">
        {mode === 'delete'
          ? <><button className="btn btn-danger btn-sm" type="button" onClick={onDelete}>{t('edit.yesDelete')}</button><button className="btn btn-secondary btn-sm" type="button" onClick={() => setMode(null)}>{t('lib.cancel')}</button></>
          : <><button className="btn btn-quiet btn-sm" type="button" onClick={() => setMode('edit')}>{t('edit.edit')}</button><button className="btn btn-danger-quiet btn-sm" type="button" onClick={() => setMode('delete')}>{t('edit.delete')}</button></>}
      </div>
    </li>
  );
}

/** Your decks: pick a topic, have Eklavya write cards from the notes, and see how many there are. */
function Decks() {
  const { t } = useT();
  const dashboard = useSelector(selectDashboard);
  const deck = useSelector(selectFlashcards);
  const selected = useSelector(selectSelectedTopicId);
  const [chosen, setChosen] = useState(null);
  const [busy, setBusy] = useState(false);
  const requested = useRef(null);
  const topics = dashboard?.mastery ?? [];
  const id = chosen ?? selected ?? dashboard?.weak_topics?.[0]?.topic_id ?? topics[0]?.topic_id ?? null;   // the list shows the first topic, so that one is picked

  useEffect(() => { setChosen(null); }, [selected]);
  useEffect(() => {   // a card picked in the search box: open its topic's deck
    const show = () => {
      if (bus.openDeck == null) return;
      setChosen(bus.openDeck);
      bus.openDeck = null;
      const box = document.querySelector('.fc-decks');
      if (box) { box.open = true; setTimeout(() => box.scrollIntoView({ block: 'start' }), 300); }
    };
    show();
    document.addEventListener('eklavya:open-deck', show);
    return () => document.removeEventListener('eklavya:open-deck', show);
  }, []);
  useEffect(() => { if (id != null && deck.topicId !== id && requested.current !== id) { requested.current = id; home.loadFlashcards(id); } }, [id, deck.topicId]);

  if (!topics.length) return <div id="fcDecks" className="flashcards"><p className="empty">{t('cards.pick')}</p></div>;
  const cards = deck.topicId === id ? deck.cards : [];
  const mistakes = cards.filter((card) => card.source === 'mistake').length;
  const change = async (task) => {
    const saved = await home.changeCard(id, task);
    if (saved) document.dispatchEvent(new CustomEvent('eklavya:deck-changed'));
    return saved;
  };
  const make = async () => { if (id == null) return; setBusy(true); await home.makeFlashcards(id); setBusy(false); };
  return (
    <div id="fcDecks" className="flashcards">
      <div className="cards-controls">
        <label className="field-label" htmlFor="cards-topic">{t('cards.topic')}</label>
        <select className="select" id="cards-topic" value={id ?? ''} onChange={(event) => setChosen(Number(event.target.value))}>
          {topics.map((tp) => <option key={tp.topic_id} value={tp.topic_id}>{tp.topic_name}</option>)}
        </select>
        <button className="btn btn-secondary" type="button" disabled={busy || id == null} onClick={make}><Icon name="cards" size={18} />{busy ? t('cards.making') : t('cards.make')}</button>
      </div>
      {cards.length === 0
        ? <p className="hint">{t('cards.empty')}</p>
        : <p className="hint" role="status">{`${cards.length} card${cards.length === 1 ? '' : 's'} in this topic${mistakes ? `, ${mistakes} from past mistakes` : ''}. They come up in your review session.`}</p>}
      <details className="notes card-write">
        <summary><span className="summary-text">{t('card.write')}</span><Icon name="caret-down" size={16} /></summary>
        <div className="notes-body"><CardForm key={id} onSave={(front, back) => change((api) => api.addCard(id, front, back))} /></div>
      </details>
      {cards.length > 0 && (
        <details className="notes card-list-box">
          <summary><span className="summary-text">{t('card.all', { n: cards.length })}</span><Icon name="caret-down" size={16} /></summary>
          <ul className="card-list">
            {cards.map((card) => <CardRow key={card.id} card={card} onSave={(front, back) => change((api) => api.editCard(card.id, front, back))} onDelete={() => change((api) => api.deleteCard(card.id))} />)}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function Flashcards() {
  const { t } = useT();
  const [menu, setMenu] = useState(false);
  const shelf = useShelf();
  const swipe = useSwipe();
  useEffect(() => {
    const away = (event) => { if (!event.target.closest('.fc-menu')) setMenu(false); };
    const esc = (event) => { if (event.key === 'Escape') setMenu(false); };
    document.addEventListener('click', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', away); document.removeEventListener('keydown', esc); };
  }, []);
  const reset = async () => {
    setMenu(false);
    if (await home.resetDeck()) { document.dispatchEvent(new CustomEvent('eklavya:deck-reset')); notifier.success("Today's deck is reset: every card is due again."); }
  };
  const boxes = [['0', 'pg.new'], ['1', 'pg.d1'], ['2', 'pg.d3'], ['3', 'pg.d7'], ['4', 'pg.d14'], ['5', 'pg.d30']];
  return (
    <section id="panel-flashcards" className="panel" role="tabpanel" aria-labelledby="tab-flashcards">
      <div className="fc-top">
        <div>
          <p className="mono">{t('pg.small')}</p>
          <h1 className="page-title"><span>{t('pg.cardsTitle')}</span><em>{t('punct.stop')}</em></h1>
          <p className="lead">{t('pg.flip')}</p>
        </div>
        <div className="fc-actions">
          <span className="fc-info">
            <button id="fcInfo" className="icon-btn" type="button" aria-describedby="fcTip" aria-label="How spaced repetition works">?</button>
            <span id="fcTip" role="tooltip" className="fc-tip">{t('pg.boxesHelp')}</span>
          </span>
          <span className="fc-menu">
            <button id="fcMore" className="icon-btn" type="button" aria-haspopup="true" aria-expanded={menu} aria-controls="fcMenu"
              aria-label="More: reset today's deck, mock round" onClick={(event) => { event.stopPropagation(); setMenu(!menu); }}>⋯</button>
            <span id="fcMenu" className="fc-menu-pop" hidden={!menu}>
              <button className="btn btn-secondary" type="button" onClick={reset}>{t('pg.reset')}</button>
              <button className="btn btn-secondary" type="button" onClick={() => { setMenu(false); document.dispatchEvent(new CustomEvent('eklavya:mock-round')); }}>{t('pg.mockRound')}</button>
            </span>
          </span>
        </div>
      </div>
      <div className="fcmain" id="fcReview" ref={swipe}><Review onNeedNotes={() => showView('library')} /></div>
      <div ref={shelf} id="fcShelf" className="fc-shelf" aria-hidden="true" title={BOXES_HELP} />
      <p className="hint fc-boxes-help">{t('pg.boxes')}</p>
      <div className="lb lb-sr" role="list" aria-label="Cards by box">
        {boxes.map(([n, key]) => <div key={n} role="listitem"><b>{n}</b><small>{t(key)}</small></div>)}
      </div>
      <details className="block fc-decks">
        <summary id="h-cards"><span>{t('progress.cards')}</span> <small className="hint">{t('pg.makeCards')}</small></summary>
        <Decks />
      </details>
    </section>
  );
}
