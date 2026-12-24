// One line the student types or says: used to fix a twin's mistake and to talk in a typed case.
import { useEffect, useRef, useState } from 'react';
import { useT } from '../hooks.js';
import { createDictation } from '../../js/lib/dictation.js';

export function SayBox({ label, send, busy, onSend }) {
  const { t, language } = useT();
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const dictation = useRef(null);
  if (!dictation.current) dictation.current = createDictation({ getLanguage: () => language, onText: setText, onState: (state) => setListening(state === 'listening') });
  useEffect(() => () => dictation.current?.stop(), []);
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    dictation.current.stop();
    if (await onSend(text.trim())) setText('');
  };
  return (
    <form className="say-box" onSubmit={submit}>
      <textarea className="field" rows={2} maxLength={600} value={text} aria-label={label} placeholder={label} disabled={busy} onChange={(e) => setText(e.target.value)} />
      <div className="wr-tools">
        {dictation.current.available() && <button className="btn btn-secondary btn-sm" type="button" disabled={busy} aria-pressed={listening}
          onClick={() => (listening ? dictation.current.stop() : dictation.current.start(text))}>{listening ? t('wr.stop') : t('wr.speak')}</button>}
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !text.trim()}>{send}</button>
      </div>
    </form>
  );
}
