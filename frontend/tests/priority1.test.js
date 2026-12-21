// Pure helpers behind Priority 1: sparklines, the demo circle's leaderboard, subjects that have not started.
import test from 'node:test';
import assert from 'node:assert/strict';

import { sparklinePath } from '../js/lib/sparkline.js';
import { groupSubjects } from '../js/lib/subjects.js';

test('sparklinePath draws oldest to newest, higher mastery higher on the line', () => {
  const path = sparklinePath([20, 60, 100], 72, 22, 2);
  const points = path.split(/[ML]/).filter(Boolean).map((p) => p.trim().split(' ').map(Number));
  assert.equal(points.length, 3);
  assert.ok(points[0][0] < points[1][0] && points[1][0] < points[2][0]);
  assert.ok(points[0][1] > points[1][1] && points[1][1] > points[2][1]);   // y grows downward, mastery grows upward
  assert.equal(sparklinePath([]), '');
});

test('a subject with no started topic has no percentage and is "Not started"', () => {
  const [fresh, begun] = groupSubjects([
    { document_id: 1, document: 'OS Notes', topic_id: 1, mastery_score: 50, started: false, source_kind: 'pdf' },
    { document_id: 2, document: 'ML Notes', topic_id: 2, mastery_score: 38, started: true }, { document_id: 2, document: 'ML Notes', topic_id: 3, mastery_score: 50, started: false },
  ]);
  assert.equal(fresh.mastery, null); assert.equal(fresh.label, 'Not started'); assert.equal(fresh.kind, 'pdf');
  assert.equal(begun.mastery, 38); assert.equal(begun.started, 1); assert.equal(begun.weak, 1);   // the topic not started does not count
});
