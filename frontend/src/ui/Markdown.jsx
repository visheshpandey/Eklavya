import { useEffect, useRef } from 'react';
import { renderMarkdown } from '../../js/lib/markdown.js';
import { typesetMath } from '../../js/lib/math.js';

/** Model text drawn by lib/markdown.js, which builds nodes with textContent only (nothing is ever parsed as HTML): code blocks, tables and maths too. */
export function Markdown({ text, terms, inline = false, as: Tag = 'div', className }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.replaceChildren(renderMarkdown(text, { terms, inline })); typesetMath(ref.current); }, [text, terms, inline]);   // formulas become typeset maths a moment later, only if there are any
  return <Tag ref={ref} className={className} />;
}
