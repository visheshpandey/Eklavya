// The call stage: the mentor frame, live captions, the voice button with its status, captions and photo tools, the full-screen
// call, and the strips under it (debate motion, lesson steps, reconnect, celebration).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { actions, session, store, voice, voiceHooks } from '../../core.js';
import { useSelector, useT } from '../../hooks.js';
import { selectBoardIndex, selectCaptions, selectCelebration, selectConnectionLost, selectLive, selectMessages, selectQuestion, selectSessionActive, selectSummary, selectVoiceStatus } from '../../../js/state/selectors.js';
import { SESSION_MODE, VOICE_STATUS } from '../../../js/lib/protocol.js';
import { isConnecting, statusKey } from '../../../js/lib/voice-phase.js';
import { currentStep, ORDER } from '../../../js/lib/stepper.js';
import { mountAvatar } from '../../../js/widgets/avatar.js';
import { mountMentorFrame } from '../../../js/avatar/system.js';
import { canScene, mountOrb } from '../../../js/motion/index.js';
import { loadTutor } from '../../../js/lib/tutor.js';
import { Icon } from '../../ui/Icon.jsx';

// The mentor frame is one element for the whole visit: the avatar engine (drawn face, 3D bust, optional video) lives inside it, and it
// moves between the Study screen and the full-screen call without being rebuilt.
let engine = null;
function mentorEngine() {
  if (engine) return engine;
  const frame = Object.assign(document.createElement('div'), { id: 'mentorFrame', className: 'mentor-frame' });
  const slot = Object.assign(document.createElement('div'), { id: 'avatar', className: 'avatar-slot mf-static' });
  frame.append(slot);
  const base = mountAvatar({ store, root: slot, getTutor: loadTutor });
  const mentor = mountMentorFrame({ store, frame, base, config: globalThis.APP_CONFIG ?? {}, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    hasWebGL: canScene(), setPlaybackMuted: (muted) => voice.setPlaybackMuted(muted) });
  mentor.setTutor(loadTutor());
  document.addEventListener('change', (event) => { if (event.target.id === 'tutor') mentor.setTutor(event.target.value); });
  engine = { frame, mentor };
  return engine;
}

function useStatusText() {
  const status = useSelector(selectVoiceStatus);
  const live = useSelector(selectLive);
  const { t } = useT();
  return { status, live, text: t(statusKey({ status, live })), connecting: isConnecting({ status, live }) };
}

function PhotoInput({ inputRef }) {
  return <input ref={inputRef} type="file" accept="image/*" capture="environment" hidden aria-label="Take or choose a photo to show Eklavya"
    onChange={async (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) await session.sendPhoto(file); }} />;
}

function CallBar({ onFullScreen }) {
  const { status: real, live, text, connecting } = useStatusText();
  const status = live.text ? VOICE_STATUS.IDLE : real;   // text mode: the orb offers the voice again instead of showing a live call
  const captions = useSelector(selectCaptions);
  const active = useSelector(selectSessionActive);
  const { t } = useT();
  const orb = useRef(null);
  const photo = useRef(null);
  const sphere = useRef(null);
  useEffect(() => {
    sphere.current = mountOrb(orb.current);
    let shown = 0;
    const { mentor } = mentorEngine();
    voiceHooks.onLevel = (level, bands) => {
      globalThis.eklavyaLevel = level;
      shown = shown * 0.7 + Math.max(0, Math.min(1, level)) * 0.3;
      orb.current?.style.setProperty('--level', shown.toFixed(3));
      sphere.current?.setLevel(level);
      mentor.setLevel(level, bands);
    };
    voiceHooks.onAudio = (chunk) => mentor.feedAudio(chunk);
    voiceHooks.onInterrupt = () => mentor.interrupt();
    return () => { voiceHooks.onLevel = () => {}; sphere.current?.destroy?.(); };
  }, []);
  useEffect(() => { sphere.current?.setState(status); if (status === VOICE_STATUS.IDLE) orb.current.style.setProperty('--level', '0'); }, [status]);
  return (
    <div className="call-bar">
      {/* its own box: the 3D orb helper wraps the button in extra elements, which must stay inside a node React never rearranges */}
      <span style={{ display: 'contents' }}>
      <button ref={orb} id="orb" className="orb" type="button" data-state={status} aria-pressed={status !== VOICE_STATUS.IDLE} onClick={session.toggle}
        aria-label={live.text ? 'Try the voice again' : status === VOICE_STATUS.IDLE ? 'Start a voice conversation' : 'End the voice conversation'}>
        {status === VOICE_STATUS.SPEAKING ? <span className="orb-bars" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <span key={i} />)}</span>
          : <span style={{ display: 'contents' }}><Icon name={status === VOICE_STATUS.IDLE || status === VOICE_STATUS.CONNECTING ? 'microphone' : 'stop'} size={36} /></span>}
      </button>
      </span>
      <div className="call-bar-text"><p id="status" className={`stage-status${connecting ? ' is-connecting' : ''}`}>{text}</p><p className="stage-hint">{t('stage.hint')}</p></div>
      <div className="call-bar-tools">
        <div id="stageTools" className="stage-tools">
          <button className="btn btn-secondary btn-sm" type="button" aria-pressed={captions} onClick={() => store.dispatch(actions.captionsToggled())}><Icon name="closed-captioning" size={18} />{t('stage.captions')}</button>
          <button className="btn btn-secondary btn-sm" type="button" disabled={!active} onClick={() => photo.current.click()}><Icon name="camera" size={18} />{t('stage.photo')}</button>
          <PhotoInput inputRef={photo} />
        </div>
        <button id="btnCallScreen" className="btn btn-secondary btn-sm" type="button" hidden={!active} onClick={onFullScreen}>{t('pg.fullScreen')}</button>
      </div>
    </div>
  );
}

/** Full-screen call: the avatar, what Eklavya just said, and the few buttons that matter. */
function CallScreen({ onClose, home }) {
  const { text, connecting, live } = useStatusText();
  const messages = useSelector(selectMessages);
  const stage = useRef(null);
  const end = useRef(null);
  const photo = useRef(null);
  useEffect(() => {
    const { frame } = mentorEngine();
    stage.current.append(frame);
    document.documentElement.classList.add('in-call');
    end.current.focus();
    return () => { home.current?.prepend(frame); document.documentElement.classList.remove('in-call'); };
  }, []);
  const last = [...messages].reverse().find((m) => m.role === 'tutor');
  return createPortal(
    <div id="call" className="call" role="dialog" aria-label="Call with Eklavya" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="call-top">
        <button className="call-btn" type="button" onClick={onClose}><Icon name="arrow-left" size={22} /><span className="visually-hidden">Back to the study screen</span></button>
        <span className="live-tag"><span className="live-dot" aria-hidden="true" />{live.ready ? 'Live' : 'Connecting…'}</span>
      </div>
      <div className="call-avatar" ref={stage} />
      <p className={`call-status${connecting ? ' is-connecting' : ''}`} role="status">{text}</p>
      <p className="call-caption" aria-live="off">{last?.text ?? ''}</p>
      <div className="call-actions">
        <button className="call-btn" type="button" onClick={() => photo.current.click()}><Icon name="camera" size={22} /><span className="visually-hidden">Show a photo</span></button>
        <button ref={end} className="call-btn call-end" type="button" onClick={() => session.stop()}><Icon name="stop" size={26} /><span className="visually-hidden">End the call</span></button>
      </div>
      <PhotoInput inputRef={photo} />
    </div>, document.body);
}

const STEP_NAMES = { teaching: 'Learn', revise: 'Recap', test: 'Test', summary: 'Summary' };

function Strips() {
  const state = useSelector((s) => s.session);
  const status = useSelector(selectVoiceStatus);
  const lost = useSelector(selectConnectionLost);
  const celebration = useSelector(selectCelebration);
  const { t } = useT();
  const [show, setShow] = useState(null);
  useEffect(() => {
    if (!celebration) return undefined;
    setShow(celebration);
    const timer = setTimeout(() => setShow(null), 2200);
    return () => clearTimeout(timer);
  }, [celebration]);
  const idle = status === VOICE_STATUS.IDLE;
  const debate = state.mode === SESSION_MODE.DEBATE && !idle && state.phase?.phase === 'debate' ? state.phase : null;
  const steps = idle ? null : ORDER[state.mode];
  const current = steps ? currentStep(steps, state) : -1;
  return (
    <>
      <div className="stage-text">
        <p id="debateTag" className="debate-tag" hidden={!debate}>
          {debate && <><strong>{`Debate: ${debate.topic}`}</strong><span>{debate.motion ? ` · Motion: ${debate.motion}` : ' · Eklavya will state the motion'}</span><span>{` · Eklavya argues ${debate.side === 'against' ? 'against' : 'for'}`}</span></>}
        </p>
        <ol id="stepper" className="stepper" aria-label="Lesson steps" hidden={!steps}>
          {steps?.map((key, i) => <li key={key} className={`step${i < current ? ' is-done' : ''}`} aria-current={i === current ? 'step' : undefined}>{i < current ? <Icon name="check-circle" size={16} /> : <span className="step-num">{i + 1}</span>}<span>{STEP_NAMES[key]}</span></li>)}
        </ol>
        <div id="reconnect" className="reconnect" role="alert" hidden={!lost}>
          {lost && <><p className="reconnect-text">{t('conn.lost')}</p><button className="btn btn-primary" type="button" onClick={() => session.reconnect()}>{t('conn.reconnect')}</button></>}
        </div>
      </div>
      <p id="celebrate" className={`celebrate${show ? ' is-on' : ''}`} role="status" hidden={!show}>{show?.text}</p>
    </>
  );
}

export function Stage() {
  const home = useRef(null);
  const [full, setFull] = useState(false);
  const captions = useSelector(selectCaptions);
  const messages = useSelector(selectMessages);
  const active = useSelector(selectSessionActive);
  const live = useSelector(selectLive);
  const question = useSelector(selectQuestion);
  const board = useSelector(selectBoardIndex);
  const summary = useSelector(selectSummary);
  const wasActive = useRef(active);
  useEffect(() => { home.current.prepend(mentorEngine().frame); }, []);
  useEffect(() => {   // a call on a phone fills the screen (text mode is not a call)
    if (active && !wasActive.current && matchMedia('(max-width: 48rem)').matches && !live.text) setFull(true);
    if (!active) setFull(false);
    wasActive.current = active;
  }, [active]);
  useEffect(() => { setFull(false); }, [question, board, summary, live.text]);   // something to look at appeared: back to the Study screen
  const last = [...messages].reverse().find((m) => m.role === 'tutor');
  return (
    <div className="stage" ref={home}>
      <p id="caption" className="caption" aria-hidden="true" hidden={!captions || !last}><span className="caption-clip"><span className="caption-text">{last?.text}</span></span></p>
      <CallBar onFullScreen={() => setFull(true)} />
      <Strips />
      {full && active && <CallScreen onClose={() => setFull(false)} home={home} />}
    </div>
  );
}
