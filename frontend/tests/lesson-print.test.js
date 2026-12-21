import assert from 'node:assert/strict';
import { test } from 'node:test';
class Node {
  constructor(tag) { this.tag = tag; this.kids = []; this.nodeType = 1; }
  setAttribute() {}
  append(...k) { this.kids.push(...k); }
  set textContent(v) { this.text = v; }
}
globalThis.document = { createElement: (t) => new Node(t), createTextNode: (t) => ({ nodeType: 3, text: t }) };
const { buildLessonPrint } = await import('../js/lib/lesson-print.js');

test('the lesson print lists points, what was hard, the next step and the whiteboards', () => {
  const nodes = buildLessonPrint({ title: 'Normal forms', created_at: '2026-12-21 10:00:00', points: ['a', 'b'], hard: [], next_step: 'Try BCNF', boards: [{ title: 'Keys' }] },
    { points: 'Points', hard: 'Hard', next: 'Next', boards: 'Boards' }).filter(Boolean);
  assert.equal(nodes.length, 5);   // title, date, points, next step, boards (no "hard" section when nothing was hard)
});
