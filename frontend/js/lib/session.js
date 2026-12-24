// Who is using the app: a login token from the backend, or "guest" (a private guest for this browser). Kept in this browser only.
// Every read and write is guarded: storage can be blocked (private windows), and the app must still start as a guest.
import { clearOffline } from './offline.js';
import { clearStudy } from './study-timer.js';

const TOKEN_KEY = 'eklavya.token';
const USER_KEY = 'eklavya.user';
const GUEST_KEY = 'eklavya.guest';
const GUEST_TOKEN_KEY = 'eklavya.guestToken';

function read(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key, value) {
  try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* keep going without it */ }
}

export const getToken = () => read(TOKEN_KEY);
/** A guest's private id on the server (one per browser). It is not a login: isSignedIn stays false. */
export const getGuestToken = () => read(GUEST_TOKEN_KEY);
export const saveGuestToken = (token) => { write(GUEST_TOKEN_KEY, token); if (token) resetGuide(); };   // a new private demo session: nothing ticked from an older one

/** The guided-demo checklist belongs to one demo session: a new session (a new guest, a sign-in, a sign-out) starts it clean. */
export const GUIDE_KEY = 'eklavya.guide';
export function resetGuide() { write(GUIDE_KEY, null); }
/** What identifies this browser to the server: the login, else the private guest. */
export const authToken = () => getToken() ?? getGuestToken();

export function getUser() {
  try { return JSON.parse(read(USER_KEY) ?? 'null'); } catch { return null; }
}

/** Signed in: keep the token and who it belongs to. */
export function saveLogin({ token, user }) {
  write(TOKEN_KEY, token);
  write(USER_KEY, JSON.stringify(user));
  write(GUEST_KEY, null);
}

export function chooseGuest() {
  resetGuide();
  write(TOKEN_KEY, null);
  write(USER_KEY, null);
  write(GUEST_KEY, '1');
}

export function signOut() {
  resetGuide();
  clearOffline();   // the next person on this phone must not find the last student's cards
  clearStudy();     // nor their running timer
  write(TOKEN_KEY, null);
  write(USER_KEY, null);
  write(GUEST_KEY, null);
}

export const isSignedIn = () => Boolean(getToken());
/** The login screen shows until the visitor signs in or picks the demo. */
export const needsLogin = () => !getToken() && read(GUEST_KEY) !== '1';
/** Whose study time the timer is keeping: unsent stretches only go up with the same student's login. */
export const studyOwner = () => (isSignedIn() ? `user:${getUser()?.id ?? ''}` : 'guest');
