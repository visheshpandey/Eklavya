// A past lesson as printable DOM (notes only: points, what was hard, next step, whiteboard titles).
import { el } from './dom.js';

/** @param {{title: string, created_at?: string, points: string[], hard: string[], next_step: string, boards?: {title: string}[]}} lesson */
export function buildLessonPrint(lesson, labels) {
  return [
    el('h1', { text: lesson.title }),
    lesson.created_at ? el('p', { class: 'pack-date', text: String(lesson.created_at).slice(0, 10) }) : null,
    el('section', {}, el('h2', { text: labels.points }), el('ul', {}, lesson.points.map((p) => el('li', { text: p })))),
    lesson.hard.length ? el('section', {}, el('h2', { text: labels.hard }), el('ul', {}, lesson.hard.map((p) => el('li', { text: p })))) : null,
    lesson.next_step ? el('section', {}, el('h2', { text: labels.next }), el('p', { text: lesson.next_step })) : null,
    lesson.boards?.length ? el('section', {}, el('h2', { text: labels.boards }), el('ul', {}, lesson.boards.map((b) => el('li', { text: b.title })))) : null,
  ];
}
