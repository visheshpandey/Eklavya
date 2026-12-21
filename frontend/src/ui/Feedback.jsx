import { useSelector } from '../hooks.js';
import { selectBanner, selectToasts } from '../../js/state/selectors.js';

/** The red error strip under the header. */
export function Banner() {
  const message = useSelector(selectBanner);
  return <div id="banner" className="banner" role="alert" hidden={!message}>{message ?? ''}</div>;
}

/** Short-lived messages at the bottom of the screen; also read out by screen readers. */
export function Toasts() {
  const toasts = useSelector(selectToasts);
  return <div id="toasts" className="toasts" role="status" aria-live="polite">{toasts.map((toast) => <div key={toast.id} className={`toast ${toast.kind}`}>{toast.text}</div>)}</div>;
}
