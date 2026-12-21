// Login screen: sign in, create an account, Google, forgotten password (an emailed link), or try the demo as a guest.
// A modal <dialog>. It cannot be dismissed while the visitor has made no choice yet; a guest can close it and come back from the top bar.
// Google and the reset email only appear when the server has them set up.
import { useEffect, useRef, useState } from 'react';
import { backend } from '../core.js';
import { chooseGuest, needsLogin, saveGuestToken, saveLogin } from '../../js/lib/session.js';

const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client';
let googleScript = null;
function loadGoogle() {
  googleScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GOOGLE_SCRIPT;
    script.async = true;
    script.onload = () => resolve(globalThis.google);
    script.onerror = () => { googleScript = null; reject(new Error('Google sign-in could not load.')); };
    document.head.append(script);
  });
  return googleScript;
}

/** Reload without one-time parameters (a used reset link, a notification's view); signing in or out starts again from Today. */
const cleanAddress = () => {
  const url = new URL(location.href);
  ['reset', 'view'].forEach((key) => url.searchParams.delete(key));
  url.hash = '';
  return url.href;
};
const finishLogin = (result) => {
  if (result.adopted) saveGuestToken(null);   // the guest was moved into the account and removed: its token no longer works
  saveLogin(result);
  location.replace(cleanAddress());
};
const notes = (count) => `${count} ${count === 1 ? 'note' : 'notes'}`;

function Field({ id, label, ...props }) {
  return <label className="auth-field" htmlFor={id}><span>{label}</span><input id={id} className="field" required {...props} /></label>;
}

const TITLES = { login: 'Welcome back', signup: 'Create your account', forgot: 'Reset your password', reset: 'Choose a new password' };
const BUTTONS = { login: 'Sign in', signup: 'Create my account', forgot: 'Email me a reset link', reset: 'Save and sign in' };

/** `request` is {mode, token} to open it (mode: login | signup | forgot | reset), or null for closed. */
export function AuthDialog({ request, onClose, guest }) {
  const dialog = useRef(null);
  const [mode, setMode] = useState('login');
  const [token, setToken] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [info, setInfo] = useState('');
  const [features, setFeatures] = useState(null);
  const [ownNotes, setOwnNotes] = useState(0);   // files this guest added themselves (not the sample notes): they can come along
  const [bring, setBring] = useState(true);
  const bringRef = useRef(false);
  const mustChoose = needsLogin();
  const firstChoice = mustChoose && mode === 'login';   // a first-time visitor: the demo comes first, signing in is still right there
  const google = useRef(null);

  useEffect(() => { backend.authConfig().then(setFeatures).catch(() => { /* no extras: email and password still work */ }); }, []);
  useEffect(() => {
    const node = dialog.current;
    if (request) {
      setMode(request.mode ?? 'login'); setToken(request.token ?? null); setBusy(false); setMessage(''); setInfo(''); setBring(true);
      backend.me().then((me) => setOwnNotes(me.guest ? me.own_notes ?? 0 : 0)).catch(() => setOwnNotes(0));
      if (!node.open) node.showModal();
    } else if (node.open) node.close();
  }, [request]);

  const submit = async (task) => {
    setBusy(true); setMessage(''); setInfo('');
    try { setInfo((await task()) ?? ''); } catch (error) { setMessage(error.message); }
    setBusy(false);
  };
  const go = (next) => { setMode(next); setMessage(''); setInfo(''); setBusy(false); };

  const onSubmit = (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    const password = String(data.get('password') ?? '');
    if (mode === 'login' || mode === 'signup') {
      if (!email || !password) { setMessage('Enter your email and password.'); return; }
      submit(async () => finishLogin(mode === 'signup' ? await backend.signup({ name: String(data.get('name') ?? '').trim(), email, password })
        : await backend.login({ email, password, bring_guest: ownNotes > 0 && bring })));
    } else if (mode === 'forgot') {
      if (!email) { setMessage('Enter your email.'); return; }
      submit(async () => (await backend.forgotPassword(email)).message);
    } else {
      submit(async () => finishLogin(await backend.resetPassword(token, password)));
    }
  };

  const showGoogle = Boolean(features?.google_client_id) && (mode === 'login' || mode === 'signup');
  bringRef.current = ownNotes > 0 && (mode === 'signup' || bring);   // read when Google answers, long after this render
  useEffect(() => {
    if (!showGoogle || !google.current) return;
    const slot = google.current;
    loadGoogle().then((g) => {
      if (!slot.isConnected) return;
      g.accounts.id.initialize({ client_id: features.google_client_id, callback: ({ credential }) => submit(async () => finishLogin(await backend.google(credential, bringRef.current))) });
      g.accounts.id.renderButton(slot, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 320 });
    }).catch(() => { slot.textContent = 'Google sign-in could not load. Use your email instead.'; });
  }, [showGoogle, features]);

  const demo = (classes) => <button className={classes} id="auth-demo" type="button" onClick={guest}>Try without an account</button>;
  const links = {
    login: [features?.email && <button key="f" className="link-btn" type="button" onClick={() => go('forgot')}>Forgot password?</button>,
      <button key="s" className="link-btn" type="button" onClick={() => go('signup')}>New here? Create an account</button>],
    signup: [<button key="l" className="link-btn" type="button" onClick={() => go('login')}>I already have an account</button>],
    forgot: [<button key="l" className="link-btn" type="button" onClick={() => go('login')}>Back to sign in</button>],
    reset: [<button key="l" className="link-btn" type="button" onClick={() => go('login')}>Back to sign in</button>],
  }[mode];
  const emailProps = { type: 'email', autoComplete: 'email', inputMode: 'email', name: 'email' };

  return (
    <dialog id="auth" className="auth" ref={dialog} aria-labelledby="auth-title"
      onCancel={(event) => { if (mustChoose || mode === 'reset') event.preventDefault(); else onClose(); }}>
      {request && (
        <div className="auth-card">
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true">E</span>
            <div>
              <h2 id="auth-title">{firstChoice ? 'Welcome to Eklavya' : TITLES[mode]}</h2>
              <p className="hint">{firstChoice ? 'A study mentor that teaches from your syllabus, out loud, in Hinglish.' : 'Your notes and progress stay with your account.'}</p>
            </div>
          </div>
          {firstChoice && demo('btn btn-primary btn-lg')}
          {firstChoice && <div className="auth-or" aria-hidden="true"><span>or sign in</span></div>}
          {showGoogle && <div className="google-slot" ref={google} />}
          {showGoogle && <div className="auth-or" aria-hidden="true"><span>or with email</span></div>}
          <form className="auth-form" noValidate onSubmit={onSubmit} key={mode}>
            {mode === 'login' && <><Field id="auth-email" label="Email" {...emailProps} autoFocus={!firstChoice} /><Field id="auth-password" label="Password" type="password" autoComplete="current-password" name="password" />
              {ownNotes > 0 && <label className="auth-check"><input type="checkbox" checked={bring} onChange={(event) => setBring(event.target.checked)} /><span>Bring the {notes(ownNotes)} I added as a guest into this account</span></label>}</>}
            {mode === 'signup' && <><Field id="auth-name" label="Your name" type="text" autoComplete="name" maxLength="80" name="name" autoFocus /><Field id="auth-email" label="Email" {...emailProps} />
              <Field id="auth-password" label="Password" type="password" autoComplete="new-password" minLength="8" name="password" /><p className="hint">At least 8 characters.</p>
              {ownNotes > 0 && <p className="hint">Your {notes(ownNotes)} and your progress come with you.</p>}</>}
            {mode === 'forgot' && <><p className="hint">Enter your account email. We send a link that lets you choose a new password.</p><Field id="auth-email" label="Email" {...emailProps} autoFocus /></>}
            {mode === 'reset' && <><Field id="auth-password" label="New password" type="password" autoComplete="new-password" minLength="8" name="password" autoFocus /><p className="hint">At least 8 characters.</p></>}
            <p className="auth-error" role="alert" hidden={!message}>{message}</p>
            <p className="auth-info" role="status" hidden={!info}>{info}</p>
            <button className={`btn ${firstChoice ? 'btn-secondary' : 'btn-primary'} btn-lg`} type="submit" disabled={busy}>{busy ? 'One moment…' : BUTTONS[mode]}</button>
          </form>
          <div className="auth-links">{links}</div>
          {!firstChoice && (mode === 'login' || mode === 'signup') && <div className="auth-or" aria-hidden="true"><span>or</span></div>}
          {!firstChoice && (mode === 'login' || mode === 'signup') && demo('btn btn-secondary')}
          <p className="hint auth-privacy"><a href="/privacy.html" target="_blank" rel="noopener">How Eklavya treats your data</a></p>
        </div>
      )}
    </dialog>
  );
}

/** What "Try the demo" does: a private guest for this browser, then a clean reload. */
export function startGuest(signedIn) {
  if (signedIn || needsLogin()) { chooseGuest(); location.replace(cleanAddress()); return true; }
  return false;
}
