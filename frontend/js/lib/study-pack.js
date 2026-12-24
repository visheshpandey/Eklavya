// The printable study pack, built as DOM and printed with the browser's dialog.
import { el } from './dom.js';

function boardText(board) {
  if (board.kind === 'formula') return [board.formula, ...board.items, board.result].filter(Boolean).join('\n');
  if (board.kind === 'steps') return board.items.map((s, i) => `${i + 1}. ${s}`).join('\n');
  if (board.kind === 'flow') return board.items.join(' → ');
  if (board.kind === 'timeline') return board.rows.map((r) => r.join(': ')).join('\n');
  if (board.kind === 'graph') return [board.headers.join(' | '), ...board.points.map((p) => p.join(' | '))].join('\n');
  return [board.headers.join(' | '), ...board.rows.map((r) => r.join(' | '))].join('\n');
}

/** The printable pack as DOM (pure apart from creating elements, so it can be checked in a test page). */
export function buildPack({ dashboard, mission, boards, cards, date = new Date() }) {
  const mastery = dashboard?.mastery ?? [];
  const mistakes = dashboard?.mistakes ?? [];   // every misconception, open ones first; fixed ones are marked
  return [
    el('h1', { text: 'Eklavya study pack' }),
    el('p', { class: 'pack-date', text: date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) }),
    mission ? el('section', {}, el('h2', { text: `Mission: ${mission.title}` }), el('p', { text: mission.reason }),
      el('ol', {}, mission.tasks.map((task) => el('li', { text: task })))) : null,
    mastery.length ? el('section', {}, el('h2', { text: 'Mastery' }),
      el('table', {}, el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Topic' }), el('th', { scope: 'col', text: 'Mastery' }))),
        el('tbody', {}, mastery.map((m) => el('tr', {}, el('td', { text: m.topic_name }), el('td', { text: `${Math.round(m.mastery_score)}%` })))))) : null,
    mistakes.length ? el('section', {}, el('h2', { text: 'Mistakes' }),
      el('ul', {}, mistakes.map((m) => el('li', { class: m.resolved ? 'pack-resolved' : null },
        el('strong', { text: `${m.topic}: ` }), m.text, m.resolved ? ' (resolved)' : ' (to fix)')))) : null,
    boards.length ? el('section', {}, el('h2', { text: 'Whiteboards from today' }),
      boards.map((b) => el('div', { class: 'pack-board' }, el('h3', { text: b.title }), el('pre', { text: boardText(b) })))) : null,
    cards.length ? el('section', {}, el('h2', { text: 'Flashcards' }),
      el('dl', {}, cards.flatMap((c) => [el('dt', { text: `${c.topic}: ${c.front}` }), el('dd', { text: c.back })]))) : null,
  ];
}

/** The printable one-page sheets of a subject as DOM. ``words`` holds the labels (so they follow the student's language). */
export function buildSheets({ subject, sheets, words, date = new Date() }) {
  return [
    el('h1', { text: `${subject}: ${words.title}` }),
    el('p', { class: 'pack-date', text: date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) }),
    sheets.map((sheet) => el('section', { class: 'pack-sheet' }, el('h2', { text: sheet.title }),
      sheet.definitions.length ? el('div', {}, el('h3', { text: words.definitions }), el('dl', {}, sheet.definitions.flatMap((d) => [el('dt', { text: d.term }), el('dd', { text: d.meaning })]))) : null,
      sheet.formulas.length ? el('div', {}, el('h3', { text: words.formulas }), el('ul', {}, sheet.formulas.map((f) => el('li', { text: f })))) : null,
      sheet.must_know.length ? el('div', {}, el('h3', { text: words.mustKnow }), el('ul', {}, sheet.must_know.map((m) => el('li', { text: m })))) : null,
      sheet.asked.length ? el('div', {}, el('h3', { text: words.askedQs }), el('ul', {}, sheet.asked.map((q) => el('li', { text: `${q.question} (${q.marks})` })))) : null,
      sheet.mistakes.length ? el('div', {}, el('h3', { text: words.mistakes }), el('ul', {}, sheet.mistakes.map((m) => el('li', {}, el('strong', { text: `${m.topic}: ` }), m.text)))) : null)),
  ];
}
