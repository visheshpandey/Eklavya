// The conversation: live transcript bubbles, typing dots, the text box, and how the tutor heard you.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { session } from '../../core.js';
import { useSelector, useT } from '../../hooks.js';
import { selectEmotion, selectLive, selectMessages, selectTextInputEnabled, selectVoiceStatus } from '../../../js/state/selectors.js';
import { isRepeat } from '../../../js/lib/chat-repeat.js';
import { SLOW_TEXT, createTypingTimer } from '../../../js/lib/typing-timeout.js';
import { VOICE_STATUS } from '../../../js/lib/protocol.js';

function Chat() {
  const messages = useSelector(selectMessages);
  const status = useSelector(selectVoiceStatus);
  const { t } = useT();
  const root = useRef(null);
  const stick = useRef(true);
  const [slow, setSlow] = useState(false);
  const timer = useRef(null);
  timer.current ??= createTypingTimer({ onSlow: () => setSlow(true) });
  const typing = status === VOICE_STATUS.CONNECTING || (status !== VOICE_STATUS.IDLE && messages.at(-1)?.role === 'user');
  useEffect(() => { if (typing) timer.current.start(); else { timer.current.stop(); setSlow(false); } }, [typing, messages]);
  useEffect(() => () => timer.current.stop(), []);
  // follow the newest message only while the reader is near the bottom; their own message always brings the chat down
  useLayoutEffect(() => { if (stick.current || messages.at(-1)?.role === 'user') root.current.scrollTop = root.current.scrollHeight; }, [messages, typing]);
  return (
    <div ref={root} id="chat" className={`chat${messages.length ? ' has-msgs' : ''}`} role="log" aria-live="off" aria-label="Conversation" tabIndex={0}
      onScroll={(e) => { const n = e.currentTarget; stick.current = n.scrollHeight - n.scrollTop - n.clientHeight < 48; }}>
      <p className="chat-empty">{t('pg.trySay')}</p>
      {messages.map((message, i) => (
        <div key={`${i}-${message.role}`} className={`msg ${message.role}${message.cut ? ' cut' : ''}`} hidden={isRepeat(messages, i)}>
          <span className="who">{message.role === 'user' ? 'You' : 'Eklavya'}</span>
          {message.image && <img className="msg-photo" src={message.image} alt="The photo you shared" width="160" />}
          <p>{message.text}</p>
          {message.retry && <button className="btn btn-secondary btn-sm" type="button" onClick={() => session.retryReply()}>Retry</button>}
        </div>
      ))}
      {typing && <div className={`msg tutor typing${slow ? ' is-slow' : ''}`} aria-hidden={!slow}><span className="who">Eklavya</span><p>{slow ? SLOW_TEXT : <><i /><i /><i /></>}</p></div>}
    </div>
  );
}

function Composer() {
  const enabled = useSelector(selectTextInputEnabled);
  const { t } = useT();
  const [text, setText] = useState('');
  const send = (event) => { event.preventDefault(); const value = text.trim(); if (!value) return; session.sendText(value); setText(''); };
  return (
    <form id="textform" className="composer" autoComplete="off" onSubmit={send}>
      <label className="visually-hidden" htmlFor="textin">{t('pg.message')}</label>
      <input id="textin" className="field" type="text" placeholder={t('composer.placeholder')} disabled={!enabled} value={text} onChange={(e) => setText(e.target.value)} />
      <button id="textsend" className="btn btn-primary" type="submit" disabled={!enabled}>{t('composer.send')}</button>
    </form>
  );
}

function Emotion() {
  const emotion = useSelector(selectEmotion);
  if (!emotion) return <div id="emotion" className="emotion" hidden />;
  return (
    <div id="emotion" className="emotion">
      <div className="emotion-head"><h3 className="emotion-title">How you sound</h3>{emotion.topic && <span className="pill">{emotion.topic}</span>}</div>
      {[['confusion', 'Confused'], ['confidence', 'Confident'], ['frustration', 'Frustrated']].map(([key, label]) => {
        const percent = Math.round((emotion[key] ?? 0) * 100);
        return <div className="meter-row" key={key}><span>{label}</span><span className="meter" role="img" aria-label={`${label} ${percent}%`}><span style={{ width: `${percent}%` }} /></span><span className="meter-val">{`${percent}%`}</span></div>;
      })}
      {emotion.note && <p className="emotion-note">{emotion.note}</p>}
    </div>
  );
}

export function Convo() {
  const status = useSelector(selectVoiceStatus);
  const live = useSelector(selectLive);
  const { t } = useT();
  return (
    <div className="study-side">
      <section className="convo" aria-labelledby="convo-title">
        <header className="convo-head"><h3 id="convo-title">{t('convo.title')}</h3><span id="liveTag" className="live-tag" hidden={status === VOICE_STATUS.IDLE || !live.ready || live.text}><span className="live-dot" aria-hidden="true" />Live</span></header>
        <Chat />
        <Composer />
      </section>
      <Emotion />
    </div>
  );
}
