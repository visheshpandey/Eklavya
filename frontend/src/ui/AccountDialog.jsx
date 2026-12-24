// Account menu for a signed-in student: daily reminders (push and email), change password, delete the account, sign out.
import { useEffect, useRef, useState } from 'react';
import { backend } from '../core.js';
import { deviceSubscribed, pushSupported, subscribeDevice, unsubscribeDevice } from '../../js/lib/push.js';
import { signOut } from '../../js/lib/session.js';
import { timer } from '../study.js';
import { Icon } from './Icon.jsx';

const home = () => { const url = new URL(location.href); url.hash = ''; location.replace(url.href); };
const leave = async () => {   // sign out: this device stops getting the old account's reminders
  try { const old = await unsubscribeDevice(); if (old) await backend.pushUnsubscribe(old); } catch { /* signing out still works */ }
  timer.end();   // a running study clock stops here, and while we still have the login its time is sent and friends stop seeing "studying now"
  await Promise.race([timer.flush(false), new Promise((done) => setTimeout(done, 4000))]);
  signOut();
  home();
};

export function AccountDialog({ onClose }) {
  const dialog = useRef(null);
  const [me, setMe] = useState(null);
  const [reminders, setReminders] = useState(null);
  const [device, setDevice] = useState(false);
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState('');
  const [password, setPassword] = useState({ current: '', next: '' });
  const [confirmText, setConfirmText] = useState('');

  useEffect(() => {
    dialog.current.showModal();
    Promise.all([backend.me(), backend.reminders(), deviceSubscribed()]).then(([a, b, c]) => { setMe(a); setReminders(b); setDevice(c); })
      .catch((error) => { setMe({ name: '', email: '', has_password: true }); setNotes({ reminders: `!${error.message}` }); });
  }, []);

  const act = async (section, task) => {
    setBusy(section); setNotes((n) => ({ ...n, [section]: '' }));
    try { const text = (await task()) ?? ''; setNotes((n) => ({ ...n, [section]: text })); }
    catch (error) { setNotes((n) => ({ ...n, [section]: `!${error.message}` })); }
    setBusy('');
  };
  const note = (section) => { const text = notes[section] ?? ''; return <p className={`account-note is-${text.startsWith('!') ? 'bad' : 'ok'}`} role="status" hidden={!text}>{text.replace(/^!/, '')}</p>; };

  const togglePush = (on) => act('reminders', async () => {
    if (on) { setReminders(await backend.pushSubscribe(await subscribeDevice(reminders.push_key))); setDevice(true); return 'Notifications are on for this device. You get one a day at about 7 pm.'; }
    const old = await unsubscribeDevice();
    if (old) setReminders(await backend.pushUnsubscribe(old));
    setDevice(false);
    return 'Notifications are off for this device.';
  });
  const toggleEmail = (on) => act('reminders', async () => { const next = await backend.saveReminders({ email: on }); setReminders(next); return next.email ? `A daily email goes to ${me.email}.` : 'Daily emails are off.'; });
  const test = () => act('reminders', async () => { const sent = await backend.testReminder(); return sent.push || sent.email ? 'Sent. It should arrive in a few seconds.' : '!Nothing was delivered. Turn notifications off and on again.'; });
  const changePassword = (e) => { e.preventDefault(); act('password', async () => { await backend.changePassword(password.current, password.next); setMe({ ...me, has_password: true }); setPassword({ current: '', next: '' }); return 'Password saved.'; }); };
  const remove = (e) => { e.preventDefault(); act('delete', async () => { await backend.deleteAccount(me.has_password ? confirmText : '', me.has_password ? '' : confirmText); signOut(); home(); return 'Deleted.'; }); };

  return (
    <dialog id="account" className="auth account" aria-labelledby="account-title" ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }}>
      {!me ? <div className="auth-card"><p className="hint">Loading your account…</p></div> : (
        <div className="auth-card account-card">
          <div className="account-head">
            <div><h2 id="account-title">{me.name || 'Your account'}</h2><p className="hint">{`${me.email}${me.google ? ' · Google' : ''}`}</p></div>
            <button className="icon-btn" type="button" aria-label="Close" onClick={() => dialog.current.close()}><Icon name="x" size={18} /></button>
          </div>
          {reminders?.enabled && <section className="account-section" aria-labelledby="acc-rem">
            <h3 id="acc-rem">Daily reminder</h3>
            {!reminders ? <p className="hint">Loading…</p> : (
              <div className="account-stack">
                {reminders.push_available && pushSupported()
                  ? <label className="switch-row"><input type="checkbox" role="switch" checked={device} disabled={Boolean(busy)} onChange={(e) => togglePush(e.target.checked)} /><span><strong>Notifications on this device</strong><span className="hint">A short note when topics or cards are due.</span></span></label>
                  : <p className="hint">{reminders.push_available ? 'This browser cannot show notifications. Use Chrome, or install the app.' : 'Notifications are not set up on this server yet.'}</p>}
                {reminders.email_available && <label className="switch-row"><input type="checkbox" role="switch" checked={Boolean(reminders.email)} disabled={Boolean(busy)} onChange={(e) => toggleEmail(e.target.checked)} /><span><strong>Daily email</strong><span className="hint">{me.email}</span></span></label>}
                {(device || reminders.email) && <button className="btn btn-secondary btn-sm" type="button" disabled={Boolean(busy)} onClick={test}><Icon name="bell" size={16} />Send me a test</button>}
                {note('reminders')}
              </div>
            )}
          </section>}
          <section className="account-section" aria-labelledby="acc-pw">
            <h3 id="acc-pw">Password</h3>
            <form className="account-stack" onSubmit={changePassword}>
              {me.has_password
                ? <label className="auth-field" htmlFor="acc-current"><span>Current password</span><input id="acc-current" className="field" type="password" autoComplete="current-password" value={password.current} onChange={(e) => setPassword({ ...password, current: e.target.value })} /></label>
                : <p className="hint">You sign in with Google. Set a password to also sign in with your email.</p>}
              <label className="auth-field" htmlFor="acc-new"><span>New password (at least 8 characters)</span><input id="acc-new" className="field" type="password" autoComplete="new-password" minLength="8" value={password.next} onChange={(e) => setPassword({ ...password, next: e.target.value })} /></label>
              <button className="btn btn-secondary" type="submit" disabled={Boolean(busy)}>{busy === 'password' ? 'Saving…' : me.has_password ? 'Change password' : 'Set a password'}</button>
              {note('password')}
            </form>
          </section>
          <details className="notes account-danger">
            <summary><span className="summary-text">Delete my account</span><Icon name="caret-down" size={16} /></summary>
            <div className="notes-body">
              <form className="account-stack" onSubmit={remove}>
                <p className="hint">This erases your account, notes, progress, flashcards and reminders. It cannot be undone. <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a></p>
                <label className="auth-field" htmlFor="acc-delete"><span>{me.has_password ? 'Your password, to confirm' : `Type ${me.email} to confirm`}</span><input id="acc-delete" className="field" type={me.has_password ? 'password' : 'email'} autoComplete="off" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></label>
                <button className="btn btn-danger" type="submit" disabled={Boolean(busy)}>{busy === 'delete' ? 'Deleting…' : 'Delete my account forever'}</button>
                {note('delete')}
              </form>
            </div>
          </details>
          <button className="btn btn-secondary" type="button" onClick={leave}>Sign out</button>
        </div>
      )}
    </dialog>
  );
}
