// First-run guide for a new signed-in student: tutor language, add notes, how talking works. Shown once.
import { useEffect, useRef, useState } from 'react';
import { actions, notes, session, showView, store } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectDashboard, selectOnboarding } from '../../js/state/selectors.js';
import { LANGUAGES, SESSION_MODE } from '../../js/lib/protocol.js';
import { Icon } from './Icon.jsx';

const CHOICES = [[LANGUAGES.HINGLISH, 'Hinglish', 'Mix of Hindi and English'], [LANGUAGES.ENGLISH, 'English', 'Simple English'], [LANGUAGES.HINDI, 'हिन्दी', 'शुद्ध हिन्दी']];

export function Onboarding() {
  const open = useSelector(selectOnboarding);
  const hasNotes = Boolean(useSelector(selectDashboard)?.mastery?.length);
  const { t, language } = useT();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const dialog = useRef(null);
  useEffect(() => { if (open && !dialog.current.open) dialog.current.showModal(); if (!open && dialog.current.open) dialog.current.close(); }, [open]);
  const finish = (next) => { try { localStorage.setItem('eklavya.onboarded', '1'); } catch { /* show it again next time */ } store.dispatch(actions.onboardingSet(false)); next?.(); };
  return (
    <dialog id="onboarding" className="onboarding" aria-labelledby="onb-title" ref={dialog} onCancel={(e) => { e.preventDefault(); finish(); }}>
      {open && (
        <>
          <p className="onb-step">{t('onb.step', { n: step })}</p>
          <div className="onb-body">
            {step === 1 && <><h2 id="onb-title">{t('onb.langTitle')}</h2><p className="hint">{t('onb.langBody')}</p>
              <div className="onb-choices" role="group" aria-labelledby="onb-title">{CHOICES.map(([value, name, note]) => <button key={value} className="onb-choice" type="button" aria-pressed={language === value} lang={value === 'hindi' ? 'hi' : undefined} onClick={() => store.dispatch(actions.languageChanged(value))}><strong>{name}</strong><span>{note}</span></button>)}</div></>}
            {step === 2 && <><h2 id="onb-title">{t('onb.notesTitle')}</h2><p className="hint">{hasNotes ? t('onb.haveNotes') : t('onb.notesBody')}</p>
              {!hasNotes && <div className="onb-actions-row">
                <button className="btn btn-primary" type="button" onClick={() => finish(() => { showView('library'); setTimeout(() => document.getElementById('file')?.click(), 100); })}><Icon name="upload-simple" size={18} />{t('notes.upload')}</button>
                <button className="btn btn-secondary" type="button" disabled={busy} aria-busy={busy} onClick={async () => { setBusy(true); await notes.loadDemo(); setBusy(false); }}>{busy ? t('notes.loading') : t('notes.demo')}</button>
              </div>}</>}
            {step === 3 && <><div className="onb-mic" aria-hidden="true"><Icon name="microphone" size={36} /></div><h2 id="onb-title">{t('onb.micTitle')}</h2><p className="hint">{t('onb.micBody')}</p></>}
          </div>
          <div className="onb-footer">
            {step > 1 ? <button className="btn btn-quiet" type="button" onClick={() => setStep(step - 1)}>{t('onb.back')}</button> : <button className="btn btn-quiet" type="button" onClick={() => finish()}>{t('onb.skip')}</button>}
            {step < 3 ? <button className="btn btn-primary" type="button" onClick={() => setStep(step + 1)}>{t('onb.next')}<Icon name="arrow-right" size={18} /></button>
              : <div className="onb-actions-row"><button className="btn btn-quiet" type="button" onClick={() => finish()}>{t('onb.later')}</button>
                <button className="btn btn-primary" type="button" disabled={!hasNotes} onClick={() => finish(() => { showView('study'); session.start(SESSION_MODE.FREE); })}><Icon name="microphone" size={18} />{t('onb.hello')}</button></div>}
          </div>
        </>
      )}
    </dialog>
  );
}
