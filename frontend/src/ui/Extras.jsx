// Small always-present helpers: the screen-reader announcer and the "waking up the server" note.
import { useEffect, useRef, useState } from 'react';
import { store } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectBoards, selectConnectionLost, selectMessages, selectView, selectVoiceStatus } from '../../js/state/selectors.js';
import { VOICE_STATUS } from '../../js/lib/protocol.js';
import { warmup } from '../../js/lib/warmup.js';
import { mountWakeToast } from '../../js/widgets/wake-toast.js';
import { isSignedIn } from '../../js/lib/session.js';
import { Icon } from './Icon.jsx';

export function Announcer() {
  const messages = useSelector(selectMessages);
  const boards = useSelector(selectBoards);
  const status = useSelector(selectVoiceStatus);
  const lost = useSelector(selectConnectionLost);
  const { t } = useT();
  const [text, setText] = useState('');
  const first = useRef(true);
  const last = [...messages].reverse().find((m) => m.role === 'tutor' && m.final)?.text;
  useEffect(() => { if (last) setText(`Eklavya: ${last}`); }, [last]);
  useEffect(() => { if (boards.length) setText(`On the whiteboard: ${boards.at(-1).title}.`); }, [boards.length]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const said = { [VOICE_STATUS.CONNECTING]: 'Connecting to Eklavya.', [VOICE_STATUS.LISTENING]: 'Listening.', [VOICE_STATUS.IDLE]: 'Voice conversation ended.' }[status];
    if (said) setText(said);
  }, [status]);
  useEffect(() => { if (lost) setText(t('conn.lost')); }, [lost]);
  return <div id="announcer" className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{text}</div>;
}

/** The wake-up note moves itself into whichever dialog is open, so it owns its own element on <body>, outside React's tree. */
export function useWakeToast() {
  useEffect(() => {
    const root = Object.assign(document.createElement('div'), { id: 'wakeToast', className: 'wake-toast', hidden: true });
    root.setAttribute('role', 'status');
    document.body.append(root);
    const toast = mountWakeToast({ root, warmup });
    return () => { toast.stop(); root.remove(); };
  }, []);
}
