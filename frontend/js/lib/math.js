// Typesets the formulas that lib/markdown.js left as readable text (elements with data-tex) using KaTeX.
// KaTeX is loaded only when the page holds a formula, and by a dynamic import, so the modules the tests import never need it.
// KaTeX builds DOM nodes itself (nothing is parsed as HTML) and `trust` stays off, so a formula cannot run script or load anything.
let loading = null;

function loadKatex() {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(([module]) => module.default ?? module)
    .catch(() => { loading = null; return null; });   // offline or blocked: the formulas stay readable as plain text; try again next time
  return loading;
}

/** Typeset every pending formula under `root`. Resolves when done; never throws. */
export async function typesetMath(root) {
  const pending = [...root.querySelectorAll('[data-tex]')];
  if (!pending.length) return;
  const katex = await loadKatex();
  if (!katex) return;
  for (const node of pending) {
    if (!node.isConnected) continue;   // the text changed while KaTeX was loading
    const tex = node.getAttribute('data-tex');
    try {
      katex.render(tex, node, { throwOnError: false, displayMode: node.getAttribute('data-display') === '1', trust: false, strict: 'ignore', output: 'htmlAndMathml' });
      node.removeAttribute('data-tex');
    } catch { /* the plain text stays */ }
  }
}
