// renderMarkdown draws code blocks, tables and maths, keeps every character as text (never markup), and leaves formulas ready to typeset.
import test from 'node:test';
import assert from 'node:assert/strict';

import { renderMarkdown } from '../js/lib/markdown.js';

// the smallest DOM the renderer needs, with a serializer that escapes text so "<b>" in the input can only appear as text
class Node {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.className = ''; }
  append(...kids) { this.children.push(...kids); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  set textContent(value) { this.children = [new Text(value)]; }
}
class Text { constructor(text) { this.text = text; } }
globalThis.document = {
  createElement: (tag) => new Node(tag),
  createTextNode: (text) => new Text(text),
  createDocumentFragment: () => new Node('#fragment'),
};
const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const html = (node) => {
  if (node instanceof Text) return esc(node.text);
  const inner = node.children.map(html).join('');
  if (node.tagName === '#FRAGMENT') return inner;
  const attrs = Object.entries(node.attrs).map(([k, v]) => ` ${k}="${v}"`).join('');
  return `<${node.tagName.toLowerCase()}${node.className ? ` class="${node.className}"` : ''}${attrs}>${inner}</${node.tagName.toLowerCase()}>`;
};
const draw = (text, options) => html(renderMarkdown(text, options));
const find = (node, tag) => (node.tagName === tag ? [node] : []).concat(...(node.children ?? []).filter((c) => !(c instanceof Text)).map((c) => find(c, tag)));

test('a fenced code block keeps its lines, spaces and symbols exactly, and shows the language', () => {
  const out = draw('Run this:\n```python\nfor i in range(3):\n    print(i < 2 and "x")\n```\nThen stop.');
  assert.match(out, /<pre class="md-code" data-lang="python"><code>for i in range\(3\):\n {4}print\(i &lt; 2 and "x"\)<\/code><\/pre>/);
  assert.match(out, /<p class="md-p">Run this:<\/p>/);
  assert.match(out, /<p class="md-p">Then stop\.<\/p>/);
});

test('markdown inside a code block is not interpreted, and an unclosed block runs to the end', () => {
  assert.match(draw('```\n**not bold** # not a heading\n- not a list'), /<code>\*\*not bold\*\* # not a heading\n- not a list<\/code>/);
});

test('a table becomes header and body cells, with inline marks inside cells', () => {
  const out = draw('| Key | Meaning |\n|---|:--:|\n| **Primary** | Unique id |\n| Foreign | Points to `table` |\n\nAfter.');
  assert.match(out, /<table class="md-table"><thead><tr><th>Key<\/th><th>Meaning<\/th><\/tr><\/thead>/);
  assert.match(out, /<td><strong>Primary<\/strong><\/td><td>Unique id<\/td>/);
  assert.match(out, /<td>Points to <code>table<\/code><\/td>/);
  assert.match(out, /<p class="md-p">After\.<\/p>/);
  assert.equal(find(renderMarkdown('| a | b |\n|---|---|\n| 1 | 2 |'), 'TR').length, 2);
});

test('a line with a pipe but no separator row is just text', () => {
  assert.doesNotMatch(draw('Primary | Unique row id'), /<table/);
});

test('maths that needs typesetting keeps its source and readable text; plain money is left alone', () => {
  const out = draw('Variance is $\\sigma^2 = \\frac{1}{n}$ and it costs $5 or $10.');
  assert.match(out, /<span class="math" data-tex="\\sigma\^2 = \\frac\{1\}\{n\}">/);
  assert.equal((out.match(/data-tex/g) ?? []).length, 1);
  assert.match(draw('so \\(x_i\\) holds'), /<span class="math" data-tex="x_i">/);
});

test('display maths on one line or several becomes a block with its source', () => {
  assert.match(draw('$$E = mc^2$$'), /<div class="md-math" data-display="1" data-tex="E = mc\^2">E = mc\^2<\/div>/);
  assert.match(draw('Before\n$$\n\\int_0^1 x\\,dx\n= \\frac12\n$$\nAfter'), /<div class="md-math" data-display="1" data-tex="\\int_0\^1 x\\,dx\n= \\frac12">/);
  assert.match(draw('\\[ a^2 + b^2 = c^2 \\]'), /data-tex="a\^2 \+ b\^2 = c\^2"/);
});

test('in a one-line passage, code blocks, tables and display maths flow inline', () => {
  const out = draw('See:\n```\nx = 1\n```\n$$a^2$$', { inline: true });
  assert.doesNotMatch(out, /<pre|<div/);
  assert.match(out, /<code>x = 1<\/code>/);
  assert.match(out, /data-tex="a\^2"/);
});

test('markup in the text can only ever appear as text', () => {
  const out = draw('<img src=x onerror=alert(1)>\n```\n<script>alert(1)</script>\n```\n| <b>h</b> | x |\n|---|---|\n| <i>c</i> | y |\n$$<u>t</u>$$');
  assert.doesNotMatch(out, /<img|<script|<b>|<i>|<u>/);
  assert.match(out, /&lt;script>alert\(1\)&lt;\/script>/);
});

test('the earlier behaviour is unchanged: lists, headings, fractions and highlights', () => {
  const out = draw('### Metrics\n- precision is TP/(TP+FP)\n1. first', { terms: ['precision'] });
  assert.match(out, /<p class="md-h"><strong>Metrics<\/strong><\/p>/);
  assert.match(out, /<ul class="md-list"><li><mark>precision<\/mark> is <span class="frac"/);
  assert.match(out, /<ol class="md-list"><li>first<\/li><\/ol>/);
});
