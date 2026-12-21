import { ICON_PATHS } from '../../js/lib/icons.js';

/** A Phosphor icon. The SVG markup comes from the static, trusted table in lib/icons.js (never user or model text). */
export function Icon({ name, size = 20 }) {
  const paths = ICON_PATHS[name];
  if (!paths) return null;
  return <svg className="icon" viewBox="0 0 256 256" width={size} height={size} fill="currentColor" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: paths }} />;
}
