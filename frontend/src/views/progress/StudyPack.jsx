// "Download study pack": a printable summary (mission, mastery, mistakes, today's whiteboards, flashcards). The browser's print
// dialog makes the PDF. The pack itself is built by the shared buildPack() into a print-only element on <body>.
import { useState } from 'react';
import { backend, notifier, store } from '../../core.js';
import { useT } from '../../hooks.js';
import { selectBoards, selectDashboard, selectMission } from '../../../js/state/selectors.js';
import { buildPack } from '../../../js/lib/study-pack.js';
import { render } from '../../../js/lib/dom.js';
import { USER_ID } from '../../../js/lib/config.js';
import { Icon } from '../../ui/Icon.jsx';

export function StudyPack() {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const print = async () => {
    setBusy(true);
    const [cards, boards] = await Promise.allSettled([backend.flashcards(null, USER_ID), backend.boardsToday(USER_ID)]);
    setBusy(false);
    if (cards.status === 'rejected') notifier.info('Could not load your flashcards for the pack, so it has your mastery and mistakes only.');
    const state = store.getState();
    let root = document.getElementById('printPack');
    if (!root) { root = Object.assign(document.createElement('div'), { id: 'printPack', className: 'print-pack' }); document.body.append(root); }
    render(root, buildPack({ dashboard: selectDashboard(state), mission: selectMission(state), boards: boards.value?.boards ?? selectBoards(state), cards: cards.value?.cards ?? [] }));
    window.print();
  };
  return <button id="btnPack" className="btn btn-secondary" type="button" disabled={busy} onClick={print}>{busy ? 'Preparing your pack…' : <><Icon name="printer" size={18} />{t('progress.pack')}</>}</button>;
}
