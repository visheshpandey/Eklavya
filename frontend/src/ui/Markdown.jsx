import { useEffect, useRef } from 'react';
import { renderMarkdown } from '../../js/lib/markdown.js';

/** Model text drawn by lib/markdown.js, which builds nodes with textContent only (nothing is ever parsed as HTML). */
export function Markdown({ text, terms, inline = false, as: Tag = 'div', className }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.replaceChildren(renderMarkdown(text, { terms, inline })); }, [text, terms, inline]);
  return <Tag ref={ref} className={className} />;
}
