// Command menu (Ctrl+K / Cmd+K): search pages, topics and actions, arrow keys to move, Enter to run. Also owns the one-letter
// shortcuts, which only fire when you are not typing in a field.
import { useEffect, useRef, useState } from 'react';
import { backend, bus, notes, requestMockRound, session, showView, store } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectDashboard, selectSelectedTopicId } from '../../js/state/selectors.js';
import { createShortcutGuard, isEditable } from '../../js/lib/shortcut-guard.js';
import { SESSION_MODE } from '../../js/lib/protocol.js';
import { TABS } from '../tabs.js';

const withTopic = (mode, options) => () => { showView('study'); session.start(mode, selectSelectedTopicId(store.getState()), options); };
export const ACTIONS = [
  { key: 'T', label: 'Teach me this, then test me', needsTopic: true, run: withTopic(SESSION_MODE.LEARN) },
  { key: 'Q', label: 'Just test me', needsTopic: true, run: withTopic(SESSION_MODE.TEST) },
  { key: 'M', label: 'Start or stop talking', hint: 'Voice session', run: () => { showView('study'); session.toggle(); } },
  { key: 'D', label: 'Debate Eklavya on this topic', needsTopic: true, run: withTopic(SESSION_MODE.DEBATE, { side: 'for', motion: '', style: 'friendly' }) },
  { key: 'E', label: 'Take a mock exam', hint: 'Timed paper', run: () => { showView('progress'); document.dispatchEvent(new CustomEvent('eklavya:mock-exam')); bus.mockExam = true; } },
  { key: 'U', label: 'Upload notes', run: () => { showView('library'); setTimeout(() => document.getElementById('file')?.click(), 100); } },
  { key: 'F', label: 'Flashcards: mock round', hint: 'Practice only', run: requestMockRound },
];

export function CommandMenu({ open, setOpen }) {
  const dialog = useRef(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const dashboard = useSelector(selectDashboard);
  const topicId = useSelector(selectSelectedTopicId);
  const { t } = useT();
  const [found, setFound] = useState(null);   // what the server found inside notes, cards, doubts and lesson notes
  const guard = useRef(null);
  guard.current ??= createShortcutGuard();

  useEffect(() => {
    if (open && !dialog.current.open) { setQuery(''); setActive(0); dialog.current.showModal(); dialog.current.querySelector('input').focus(); }
    if (!open && dialog.current.open) dialog.current.close();
  }, [open]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setOpen((v) => !v); return; }
      const typing = isEditable(event.target) || isEditable(document.activeElement);
      const action = ACTIONS.find((a) => a.key.toLowerCase() === event.key.toLowerCase());
      if (!action) { guard.current.note(event, { editable: typing }); return; }
      guard.current.press(event, { editable: typing, dialogOpen: Boolean(document.querySelector('dialog[open]')),
        run() { if (!action.needsTopic || selectSelectedTopicId(store.getState()) != null) action.run(); } });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const words = query.trim();
    if (!open || words.length < 2) { setFound(null); return undefined; }
    let current = true;   // an answer to an older query is dropped
    const id = setTimeout(() => backend.search(words).then((r) => { if (current) setFound(r); }).catch(() => {}), 300);
    return () => { current = false; clearTimeout(id); };
  }, [query, open]);

  const topics = dashboard?.mastery ?? [];
  const topicName = topics.find((tp) => tp.topic_id === topicId)?.topic_name;
  const weakest = dashboard?.weak_topics?.[0]?.topic_id;
  const all = [
    ...ACTIONS.map((a) => ({ ...a, group: 'Actions', disabled: a.needsTopic && topicId == null, hint: a.needsTopic && topicId == null ? 'Pick a topic first' : a.needsTopic ? topicName : a.hint })),
    ...TABS.map((tab) => ({ group: 'Pages', label: t(tab.label), run: () => showView(tab.view) })),
    { group: 'Pages', label: t('set.title'), run: () => showView('settings') },
    ...topics.map((tp) => ({ group: 'Topics', badge: String(Math.round(tp.mastery_score)), label: tp.topic_name, hint: `${tp.topic_id === weakest ? 'Weakest · ' : ''}${tp.document}`, run: () => { notes.openTopic(tp.topic_id); showView('study'); } })),
  ];
  const q = query.trim().toLowerCase();
  const openFound = (topic) => () => { if (topic == null) showView('library'); else { notes.openTopic(topic); showView('study'); } };
  const inside = q.length >= 2 && found ? [
    ...found.notes.map((n) => ({ group: t('find.notes'), label: n.text, hint: [n.topic, n.document].filter(Boolean).join(' · '), run: openFound(n.topic_id) })),
    ...found.cards.map((c) => ({ group: t('find.cards'), label: c.front, hint: c.back, run: () => { bus.openDeck = c.topic_id; showView('flashcards'); document.dispatchEvent(new CustomEvent('eklavya:open-deck')); } })),
    ...found.doubts.map((d) => ({ group: t('find.doubts'), label: d.question, run: () => { bus.doubtQuery = d.question; showView('ask'); document.dispatchEvent(new CustomEvent('eklavya:find-doubt')); } })),
    ...found.lessons.map((l) => ({ group: t('find.lessons'), label: l.title, run: () => showView('progress') })),
  ] : [];
  const items = q ? [...all.filter((item) => `${item.label} ${item.hint ?? ''}`.toLowerCase().includes(q)), ...inside] : all;
  const current = items[active] && !items[active].disabled ? active : Math.max(0, items.findIndex((i) => !i.disabled));

  const run = (item) => { if (item.disabled) return; setOpen(false); item.run(); };
  const move = (step) => {
    let next = current;
    for (let i = 0; i < items.length; i++) { next = (next + step + items.length) % items.length; if (!items[next].disabled) break; }
    setActive(next);
    requestAnimationFrame(() => document.getElementById(`cmd-${next}`)?.scrollIntoView({ block: 'nearest' }));
  };
  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
    else if (event.key === 'Enter') {
      event.preventDefault();
      if (items[current]) run(items[current]);
      else if (query.trim()) { setOpen(false); bus.askQuestion = query.trim(); showView('ask'); }
    }
  };

  let group = null;
  return (
    <dialog id="command" className="command" aria-label="Command menu" ref={dialog} onClose={() => setOpen(false)} onClick={(e) => { if (e.target === dialog.current) setOpen(false); }}>
      <div className="cmd-search">
        <input className="cmd-input" type="search" placeholder={t('find.placeholder')} autoComplete="off" role="combobox" aria-expanded="true" aria-controls="cmd-list" aria-label={t('find.placeholder')}
          aria-activedescendant={items.length ? `cmd-${current}` : ''} value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKeyDown} />
        <kbd aria-hidden="true">Esc</kbd>
      </div>
      <div id="cmd-list" className="cmd-list" role="listbox">
        {open && items.map((item, i) => {
          const heading = item.group !== group ? (group = item.group) : null;
          return (
            <div key={`${item.group}-${item.label}-${i}`} style={{ display: 'contents' }}>
              {heading && <p className="cmd-group" role="presentation">{heading}</p>}
              <button type="button" className="cmd-item" role="option" id={`cmd-${i}`} aria-selected={i === current} disabled={item.disabled} onClick={() => run(item)} onMouseMove={() => { if (!item.disabled) setActive(i); }}>
                <span className="cmd-badge" aria-hidden="true">{item.badge ?? item.key ?? ''}</span>
                <span className="cmd-text"><span className="cmd-label">{item.label}</span>{item.hint && <span className="cmd-hint">{item.hint}</span>}</span>
                {item.key && <kbd aria-hidden="true">{item.key}</kbd>}
              </button>
            </div>
          );
        })}
        {open && !items.length && <p className="cmd-empty">{`Nothing matches “${query.trim()}”. Press Enter to ask your notes instead.`}</p>}
      </div>
      <div className="cmd-foot"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span className="cmd-foot-end"><kbd>Ctrl</kbd><kbd>K</kbd> opens this anywhere</span></div>
    </dialog>
  );
}
