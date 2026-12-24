// The app's single store and controllers, built once. React components read the store through hooks (hooks.js) and call these controllers for actions.
import { USER_ID } from '../js/lib/config.js';
import { loadTheme } from '../js/lib/theme.js';
import { loadLanguage } from '../js/lib/language.js';
import { loadCaptions } from '../js/lib/captions.js';
import { loadTutor } from '../js/lib/tutor.js';
import { t } from '../js/lib/strings.js';
import { backend, onRateLimited } from '../js/services/api-client.js';
import { shrinkPhoto } from '../js/services/photo.js';
import { createStore } from '../js/state/store.js';
import { initialState, reducer } from '../js/state/reducer.js';
import { actions } from '../js/state/actions.js';
import { selectLanguage } from '../js/state/selectors.js';
import { createNotifier } from '../js/controllers/notifier.js';
import { createNotesController } from '../js/controllers/notes-controller.js';
import { createSessionController } from '../js/controllers/session-controller.js';
import { createHomeController } from '../js/controllers/home-controller.js';

export const store = createStore(reducer, initialState);
store.dispatch(actions.themeChanged(loadTheme()));
store.dispatch(actions.languageChanged(loadLanguage()));
if (!loadCaptions()) store.dispatch(actions.captionsToggled());   // captions are on unless the student switched them off

export const notifier = createNotifier(store);
onRateLimited(({ waitSeconds }) => notifier.toast('bad', t('toast.rateLimited', selectLanguage(store.getState()), { wait: waitSeconds })));

let notes;
let session;
export const uploads = { listener: null };   // the Notes screen listens here for "notes uploaded"
export const home = createHomeController({ store, backend, notifier, userId: USER_ID, onMastery: () => notes?.refresh() });
notes = createNotesController({ store, backend, notifier, userId: USER_ID, endSession: () => session.stop(), onUploaded: (result, name) => uploads.listener?.(result, name) });
session = createSessionController({ store, notes, notifier, userId: USER_ID, getLanguage: () => selectLanguage(store.getState()), getTutor: loadTutor,
  backend, onProgress: () => { home.refresh(); document.dispatchEvent(new CustomEvent('eklavya:progress')); }, preparePhoto: shrinkPhoto });
export { notes, session, backend, actions };

// sound (page turns, "Listen") and the little cross-screen requests that a button on one screen makes of another
import { createSound, loadSound } from '../js/lib/sound.js';
export const sound = createSound({ on: loadSound() });
export const bus = { mockRound: false, askQuestion: null, mapTopic: null, mockExam: false, openDeck: null, doubtQuery: null };   // set by "Start a mock round" on Progress; the Flashcards screen picks it up when it opens
export const showView = (view) => store.dispatch(actions.viewChanged(view));
export const requestMockRound = () => { bus.mockRound = true; showView('flashcards'); document.dispatchEvent(new CustomEvent('eklavya:mock-round')); };

// the voice connection. The Study room fills in `voiceHooks` (orb level, avatar audio) when it mounts; the session controller handles events and status.
import { VoiceClient } from '../js/services/voice-client.js';
export const voiceHooks = { onLevel: () => {}, onAudio: () => {}, onInterrupt: () => {}, onStandby: () => {} };
export const voice = new VoiceClient({
  onEvent: session.handleEvent, onStatus: session.handleStatus,
  onLevel: (level, bands) => voiceHooks.onLevel(level, bands),
  onAudio: (chunk) => voiceHooks.onAudio(chunk),
  onInterrupt: () => voiceHooks.onInterrupt(),
  onStandby: (ready) => voiceHooks.onStandby(ready),
});
session.attach(voice);

// open a topic and start a study mode on it (the buttons on Today, Notes and elsewhere)
export const startMode = (mode, topicId, options) => { notes.openTopic(topicId); return session.start(mode, topicId, options); };

// today's route: finishing a session that lasted a few seconds ticks off its step; so does clearing the cards due
import { loadRouteDone, saveRouteDone } from '../js/lib/route.js';
import { SESSION_MODE, VOICE_STATUS } from '../js/lib/protocol.js';
import { selectToday, selectVoiceStatus } from '../js/state/selectors.js';
export const routeDay = () => new Date().toISOString().slice(0, 10);
export function markRoute(key) {
  const done = loadRouteDone(localStorage, routeDay());
  if (done[key]) return;
  saveRouteDone(localStorage, routeDay(), { ...done, [key]: true });
  document.dispatchEvent(new CustomEvent('eklavya:route'));
}
let launch = null;
const startSession = session.start;
session.start = (mode, topicId, options) => { launch = { mode, at: Date.now() }; return startSession(mode, topicId, options); };
store.select(selectVoiceStatus, (status) => {
  if (status !== VOICE_STATUS.IDLE || !launch || Date.now() - launch.at < 4000) return;
  if (launch.mode === SESSION_MODE.REVISE) markRoute('recall');
  else if ([SESSION_MODE.LEARN, SESSION_MODE.TEST, SESSION_MODE.VIVA, SESSION_MODE.DEBATE].includes(launch.mode)) markRoute('concept');
  launch = null;
});
store.select(selectToday, (today) => { if (today && (today.cards_total ?? 0) > 0 && today.cards_due === 0) markRoute('cards'); });

// any screen can ask for the sign-in dialog; the shell listens
export const requestSignIn = () => document.dispatchEvent(new CustomEvent('eklavya:sign-in'));

// Entering the Study room connects the voice in the background (no microphone yet); leaving it ends a call (the socket closes, the mic is released).
import { endsOnLeave } from '../js/lib/voice-phase.js';
import { selectSessionActive, selectView } from '../js/state/selectors.js';
store.select(selectView, (view) => {
  if (view === 'study' && !selectSessionActive(store.getState())) session.preconnect();
  if (endsOnLeave(view, selectSessionActive(store.getState()))) session.stop();
});
