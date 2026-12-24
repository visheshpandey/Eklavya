// My Twin: an answer "you" wrote, with your own old mistakes in it. Tap a wrong line and fix it, or listen and press STOP.
import { useEffect, useRef, useState } from 'react';
import { backend, notes, notifier, sound } from '../core.js';
import { useT } from '../hooks.js';
import { SayBox } from './SayBox.jsx';
import { TopicDialog } from './TopicDialog.jsx';

export const openTwin = (detail) => document.dispatchEvent(new CustomEvent('eklavya:twin', { detail }));
const voiceFor = (line) => (/[\u0900-\u097F]/.test(line) ? 'hi-IN' : 'en-IN');

function Twin({ topicId }) {
  const { t } = useT();
  const [twin, setTwin] = useState(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState(null);
  const [said, setSaid] = useState(null);      // the answer to the last check
  const [shown, setShown] = useState(null);    // every planted line, once the student asks
  const [reading, setReading] = useState(null);   // the line being read aloud
  const [busy, setBusy] = useState(false);
  const run = useRef(0);   // a stopped reading must not carry on
  const load = async () => {
    setTwin(null); setFailed(false); setPicked(null); setSaid(null); setShown(null);
    try { setTwin(await backend.twin(topicId)); } catch (err) { setFailed(true); notifier.error(err); }
  };
  useEffect(() => { load(); return () => { run.current += 1; sound.stopSpeaking(); }; }, [topicId]);
  const hush = () => { run.current += 1; sound.stopSpeaking(); setReading(null); };
  const read = (at, mine = (run.current += 1)) => {
    if (mine !== run.current) return;
    if (at >= twin.lines.length) { setReading(null); return; }
    setReading(at);
    if (!sound.speak(twin.lines[at], voiceFor(twin.lines[at]), { force: true, onEnd: () => read(at + 1, mine) })) setReading(null);
  };
  const stop = () => { const at = reading; hush(); setPicked(at); setSaid(null); };
  const check = async (fix) => {
    setBusy(true);
    try {
      const next = await backend.twinCheck(twin.twin_id, picked, fix);
      setTwin(next); setSaid(next);
      if (next.result === 'right') { setPicked(null); notes.refresh(); }
      return next.result === 'right';
    } catch (err) { notifier.error(err); return false; } finally { setBusy(false); }
  };
  const reveal = async () => { hush(); try { setShown((await backend.twinReveal(twin.twin_id)).all); setPicked(null); } catch (err) { notifier.error(err); } };

  if (failed) return <button className="btn btn-primary" type="button" onClick={load}>{t('tw.again')}</button>;
  if (!twin) return <p className="hint" role="status">{t('tw.writing')}</p>;
  const done = shown || twin.found.length === twin.total;
  return (
    <>
      <p className="hint">{`${twin.topic}. ${t(twin.common ? 'tw.common' : 'tw.own')}`}</p>
      <p className="wr-question" role="status">{t('tw.count', { found: twin.found.length, total: twin.total })}</p>
      {!done && <div className="wr-tools">
        {reading === null
          ? <button className="btn btn-secondary btn-sm" type="button" onClick={() => { setPicked(null); read(0); }}>{t('tw.listen')}</button>
          : <button className="btn btn-primary tw-stop" type="button" onClick={stop}>{t('tw.stop')}</button>}
      </div>}
      <ol className="tw-lines">
        {twin.lines.map((line, i) => {
          const fixed = twin.found.find((f) => f.line === i) ?? shown?.find((f) => f.line === i);
          return (
            <li key={i}>
              <button type="button" className={`tw-line${fixed ? ' is-wrong' : ''}${reading === i ? ' is-read' : ''}`} disabled={Boolean(fixed) || Boolean(shown)}
                aria-pressed={picked === i} onClick={() => { hush(); setPicked(i); setSaid(null); }}>{line}</button>
              {fixed && <p className="tw-fix"><strong>{fixed.correct}</strong>{fixed.why && <span className="hint">{` ${fixed.why}`}</span>}</p>}
              {picked === i && <SayBox label={t('tw.how')} send={t('tw.check')} busy={busy} onSend={check} />}
            </li>
          );
        })}
      </ol>
      {said && <p role="status" className="hint">{said.result === 'right' ? t('tw.right') : said.result === 'not_wrong' ? t('tw.notWrong') : `${t('tw.notFixed')} ${said.feedback ?? ''}`}</p>}
      {done ? <button className="btn btn-primary btn-sm" type="button" onClick={load}>{t('tw.again')}</button>
        : <button className="btn btn-quiet btn-sm" type="button" onClick={reveal}>{t('tw.reveal')}</button>}
    </>
  );
}

export function TwinPaper() {
  const { t } = useT();
  return <TopicDialog event="eklavya:twin" title={t('tw.title')}>{(topicId) => <Twin key={topicId} topicId={topicId} />}</TopicDialog>;
}
