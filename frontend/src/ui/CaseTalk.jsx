// Real case: the topic as a made-up person. Talk to them by voice (the call in the Study room) or by typing here.
import { useState } from 'react';
import { backend, notes, notifier, startMode } from '../core.js';
import { useT } from '../hooks.js';
import { SESSION_MODE } from '../../js/lib/protocol.js';
import { SayBox } from './SayBox.jsx';
import { TopicDialog } from './TopicDialog.jsx';

export const openCase = (detail) => document.dispatchEvent(new CustomEvent('eklavya:case', { detail }));

export function CaseReport({ report }) {
  const { t } = useT();
  return (
    <div className="viva-report" role="status">
      <p className="viva-score"><strong>{report.marks}</strong>{` / ${report.out_of}`}</p>
      <div className="meter" role="img" aria-label={`${report.percent}%`}><span style={{ width: `${report.percent}%` }} /></div>
      {report.met.length > 0 && <><h4>{t('cs.met')}</h4><ul>{report.met.map((g) => <li key={g.text}>{g.text}{g.quote && <span className="hint">{` “${g.quote}”`}</span>}</li>)}</ul></>}
      {report.missed.length > 0 && <><h4>{t('cs.missed')}</h4><ul>{report.missed.map((g) => <li key={g.text}>{g.text}</li>)}</ul></>}
    </div>
  );
}

function Case({ topicId, close }) {
  const { t, language } = useT();
  const [shown, setShown] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (task) => {
    setBusy(true);
    try {
      const next = await task();
      if (next.care) { document.dispatchEvent(new CustomEvent('eklavya:care', { detail: next.care })); return false; }
      setShown(next);
      return true;
    } catch (err) { notifier.error(err); return false; } finally { setBusy(false); }
  };
  if (!shown) {
    return (
      <>
        <p>{t('cs.about')}</p>
        <p className="hint">{t('cs.learnOnly')}</p>
        <div className="wr-tools">
          <button className="btn btn-primary" type="button" disabled={busy} onClick={() => { close(); startMode(SESSION_MODE.CASE, topicId); }}>{t('cs.talk')}</button>
          <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => run(() => backend.newCase(topicId))}>{t('cs.type')}</button>
        </div>
        {busy && <p className="hint" role="status">{t('cs.writing')}</p>}
      </>
    );
  }
  return (
    <>
      <p className="wr-question">{shown.person}</p>
      {shown.role && <p className="hint">{t('cs.you', { role: shown.role })}</p>}
      <div className="case-chat" aria-live="polite">
        <p className="case-them">{shown.opening}</p>
        {shown.chat.map((m, i) => <p key={i} className={m.who === 'me' ? 'case-me' : 'case-them'}>{m.text}</p>)}
      </div>
      {shown.report ? <CaseReport report={shown.report} /> : (
        <>
          <p className="hint" role="status">{t('cs.goals', { met: shown.goals_met, total: shown.goals_total })}</p>
          <SayBox label={t('cs.say')} send={t('cs.send')} busy={busy} onSend={(text) => run(() => backend.caseSay(shown.case_id, text, language))} />
          <button className="btn btn-secondary btn-sm" type="button" disabled={busy} onClick={async () => { if (await run(() => backend.caseFinish(shown.case_id))) notes.refresh(); }}>{t('cs.finish')}</button>
        </>
      )}
    </>
  );
}

export function CaseTalk() {
  const { t } = useT();
  return <TopicDialog event="eklavya:case" title={t('cs.title')}>{(topicId, close) => <Case key={topicId} topicId={topicId} close={close} />}</TopicDialog>;
}
