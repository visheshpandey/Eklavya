// The Study room: tips, the way in (topics and modes), the topic header, then the call stage with its cards beside the conversation.
import { useEffect, useRef, useState } from 'react';
import { session, store, voice, voiceHooks } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectSessionActive, selectSessionMission, selectVoiceStatus } from '../../js/state/selectors.js';
import { focusTargetFor, isWorking } from '../../js/lib/study-focus.js';
import { VOICE_WAIT_MS } from '../../js/lib/voice-wait.js';
import { Launch } from './study/Launch.jsx';
import { Lessons, MinutesLeft } from './study/Lessons.jsx';
import { Stage } from './study/Stage.jsx';
import { CaseCard, DebateScore, QuizCard, SummaryCard, TopicHeader, VivaCard, Whiteboard } from './study/Cards.jsx';
import { Convo } from './study/Convo.jsx';
import { MissionCard } from './progress/lists.jsx';
import { Icon } from '../ui/Icon.jsx';

const HEADPHONES = 'eklavya.headphones';
const INPUT = 'eklavya.input';   // 'talk' | 'type': how this student likes to study

/** Talk or Type, always visible: studying without a microphone (a hostel, a library, a bad connection) is a normal way to study. */
function InputSwitch({ input, onChange }) {
  const { t } = useT();
  const active = useSelector(selectSessionActive);
  const text = useSelector((s) => s.session.live.text);
  return (
    <div className="input-switch" role="group" aria-label={t('study.input')}>
      {['talk', 'type'].map((kind) => (
        <button key={kind} className={`input-opt${input === kind ? ' is-on' : ''}`} type="button" aria-pressed={input === kind} onClick={() => onChange(kind)}>
          <Icon name={kind === 'talk' ? 'microphone' : 'chats-circle'} size={18} />{t(`study.${kind}`)}
        </button>
      ))}
      {input === 'talk' && active && text && <span className="hint">{t('study.talkNext')}</span>}
    </div>
  );
}

function Tips({ typing }) {
  const active = useSelector(selectSessionActive);
  const [headphones, setHeadphones] = useState(() => localStorage.getItem(HEADPHONES) !== '1');
  const [note, setNote] = useState(null);   // null | 'waiting' | 'text'
  useEffect(() => {
    if (voice.standbyReady || typing) return undefined;
    const timer = setTimeout(() => { if (!voice.standbyReady && !selectSessionActive(store.getState())) setNote('waiting'); }, VOICE_WAIT_MS);
    voiceHooks.onStandby = (ready) => { if (ready) setNote((n) => (n === 'text' ? n : null)); };
    return () => { clearTimeout(timer); voiceHooks.onStandby = () => {}; };
  }, [typing]);
  useEffect(() => { if (active || typing) setNote(null); }, [active, typing]);
  return (
    <>
      <div id="headphoneTip" className="headphone-tip" role="note" hidden={!headphones}>
        <span>Use headphones for the best experience, or tap Captions and answer by clicking.</span>
        <button className="btn btn-secondary btn-sm" type="button" onClick={() => { localStorage.setItem(HEADPHONES, '1'); setHeadphones(false); }}>Got it</button>
      </div>
      <div id="voiceNote" className="headphone-tip voice-note" role="status" hidden={!note}>
        {note === 'waiting' && <><span>Voice is still connecting…</span><button className="btn btn-secondary btn-sm" type="button" onClick={() => { session.useText(); setNote('text'); }}>Continue with text</button></>}
        {note === 'text' && <span>Text mode is on. Pick Learn, Test or another mode and answer by typing or tapping.</span>}
      </div>
    </>
  );
}

export default function Study() {
  const panel = useRef(null);
  const grid = useRef(null);
  const [input, setInput] = useState(() => (localStorage.getItem(INPUT) === 'type' ? 'type' : 'talk'));
  useEffect(() => { session.setInput(input); }, [input]);
  const choose = (kind) => { localStorage.setItem(INPUT, kind); setInput(kind); };
  const status = useSelector(selectVoiceStatus);
  const sessionState = useSelector((s) => s.session);
  const previous = useRef({ question: null, result: null, summary: null, boardIndex: -1, viva: null, verdict: null, debateScore: null });
  const working = isWorking({ active: status !== 'idle', question: sessionState.question, boards: sessionState.boards, summary: sessionState.summary,
    viva: sessionState.viva ?? sessionState.case, debateScores: sessionState.debateScores, verdict: sessionState.verdict });

  useEffect(() => {   // whatever just appeared is scrolled into view
    const next = { question: sessionState.question, result: sessionState.result, summary: sessionState.summary, boardIndex: sessionState.boardIndex,
      viva: sessionState.viva, verdict: sessionState.verdict, debateScore: sessionState.debateScores.at(-1) ?? null };
    const selector = focusTargetFor(previous.current, next);
    previous.current = next;
    if (!selector) return;
    setTimeout(() => {
      const target = panel.current?.querySelector(selector) ?? panel.current?.querySelector('#quizcard');
      if (!target || target.hidden) return;
      const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      if (selector === '#summary') window.scrollTo({ top: 0, behavior }); else target.scrollIntoView({ behavior, block: 'nearest' });
    }, 60);
  }, [sessionState]);

  useEffect(() => {   // the conversation is exactly as tall as the mentor frame beside it
    const frame = grid.current.querySelector('#mentorFrame');
    if (!frame) return undefined;
    const observer = new ResizeObserver(() => { if (frame.clientHeight) grid.current?.style.setProperty('--frame-h', `${frame.clientHeight}px`); });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={panel} id="panel-study" className={`panel${working ? ' is-working' : ''}`} role="tabpanel" aria-labelledby="tab-study">
      <Tips typing={input === 'type'} />
      <InputSwitch input={input} onChange={choose} />
      <MinutesLeft />
      <Launch />
      <TopicHeader />
      <div className="study-grid" ref={grid}>
        <div className="study-main">
          <Stage />
          <Whiteboard />
          <VivaCard />
          <CaseCard />
          <DebateScore />
          <QuizCard />
          <SummaryCard />
          <MissionCard id="studyMission" select={selectSessionMission} heading="Your next mission" />
        </div>
        <Convo />
      </div>
      {status === 'idle' && <Lessons />}
    </section>
  );
}
