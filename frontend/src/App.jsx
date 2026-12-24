import { Suspense, lazy, useEffect, useState } from 'react';
import { actions, home, notes, store } from './core.js';
import { useSelector } from './hooks.js';
import { selectDashboard, selectSessionActive, selectView } from '../js/state/selectors.js';
import { VIEWS } from '../js/state/reducer.js';
import { Banner, Toasts } from './ui/Feedback.jsx';
import { Rail } from './ui/Rail.jsx';
import { Tabs } from './ui/Tabs.jsx';
import { TopBar } from './ui/TopBar.jsx';
import { AuthDialog, startGuest } from './ui/AuthDialog.jsx';
import { AccountDialog } from './ui/AccountDialog.jsx';
import { CommandMenu } from './ui/CommandMenu.jsx';
import { Onboarding } from './ui/Onboarding.jsx';
import { CramDialog } from './ui/CramDialog.jsx';
import { WrittenPractice } from './ui/WrittenPractice.jsx';
import { TwinPaper } from './ui/TwinPaper.jsx';
import { CaseTalk } from './ui/CaseTalk.jsx';
import { StudyHost } from './ui/StudyTimer.jsx';
import { CareDialog } from './ui/CareCard.jsx';
import { Tour } from './ui/Tour.jsx';
import { Announcer, useWakeToast } from './ui/Extras.jsx';
import { Intro } from './ui/Intro.jsx';
import { useConfetti } from './motion.js';
import { useEffects } from './effects.js';
import { TOUR_STEPS, shouldAutoTour, tourSeen } from '../js/lib/first-visit.js';
import { isSignedIn, needsLogin } from '../js/lib/session.js';

// Each section is its own chunk: only the open one is downloaded and mounted.
const SECTIONS = {
  today: lazy(() => import('./views/Today.jsx')),
  library: lazy(() => import('./views/Library.jsx')),
  study: lazy(() => import('./views/Study.jsx')),
  ask: lazy(() => import('./views/Ask.jsx')),
  progress: lazy(() => import('./views/Progress.jsx')),
  flashcards: lazy(() => import('./views/Flashcards.jsx')),
  groups: lazy(() => import('./views/Groups.jsx')),
  settings: lazy(() => import('./views/Settings.jsx')),
};

const validView = (name) => Object.values(VIEWS).includes(name);
const arrivedAt = location.hash.slice(1);   // read before the address is rewritten

export function App() {
  const view = useSelector(selectView);
  const dashboard = useSelector(selectDashboard);
  const Section = SECTIONS[view];
  const live = useSelector(selectSessionActive);   // a live call hides the picker above the stage
  const signedIn = isSignedIn();
  const resetToken = new URLSearchParams(location.search).get('reset');
  // the login screen shows until the visitor signs in or picks the demo; a password-reset link opens it on the new-password form
  const [auth, setAuth] = useState(resetToken ? { mode: 'reset', token: resetToken } : needsLogin() ? { mode: 'login' } : null);
  useEffect(() => {
    const open = () => setAuth({ mode: 'login' });
    document.addEventListener('eklavya:sign-in', open);
    return () => document.removeEventListener('eklavya:sign-in', open);
  }, []);
  const [account, setAccount] = useState(false);
  const [command, setCommand] = useState(false);
  const [tour, setTour] = useState(false);
  useWakeToast();
  useConfetti();
  useEffects();
  useEffect(() => {
    const start = () => setTour(true);
    document.addEventListener('eklavya:tour', start);
    // the tour offers itself once, after the login choice, on a plain first arrival
    const params = new URLSearchParams(location.search);
    const auto = TOUR_STEPS.length && shouldAutoTour({ seen: tourSeen(), needsLogin: needsLogin(), arrivedByLink: Boolean(params.get('view') || params.get('reset') || arrivedAt),
      onboardingPending: signedIn && localStorage.getItem('eklavya.onboarded') !== '1', reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
    const timer = auto ? setTimeout(start, 1200) : null;
    return () => { document.removeEventListener('eklavya:tour', start); clearTimeout(timer); };
  }, []);
  const openAccount = () => { if (signedIn) setAccount(true); else setAuth({ mode: 'login' }); };
  useEffect(() => {   // the settings page asks for the account dialog
    const open = () => openAccount();
    document.addEventListener('eklavya:account', open);
    return () => document.removeEventListener('eklavya:account', open);
  }, []);

  // first load: the notes and dashboard, then the open address (#progress) wins over the default screen
  useEffect(() => {
    const fromAddress = location.hash.slice(1);
    if (validView(fromAddress)) store.dispatch(actions.viewChanged(fromAddress));
    const opened = new URLSearchParams(location.search).get('view');   // a reminder notification opens ?view=today
    if (validView(opened)) store.dispatch(actions.viewChanged(opened));
    if (!needsLogin()) notes.refresh().then(() => { if (isSignedIn() && localStorage.getItem('eklavya.onboarded') !== '1') store.dispatch(actions.onboardingSet(true)); });   // no identity yet: nothing may be requested
    const onHash = () => { if (validView(location.hash.slice(1))) store.dispatch(actions.viewChanged(location.hash.slice(1))); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { if (location.hash.slice(1) !== view) history.replaceState(null, '', `#${view}`); window.scrollTo({ top: 0 }); }, [view]);
  useEffect(() => { if (dashboard) home.refresh(); }, [dashboard]);   // the dashboard (re)loaded: Today, plan and cards follow
  useEffect(() => {   // the Cards and Today screens are fetched once the app is idle, so the service worker has them for a day with no network
    const warm = () => { import('./views/Flashcards.jsx').catch(() => {}); import('./views/Today.jsx').catch(() => {}); };
    const id = window.requestIdleCallback ? requestIdleCallback(warm, { timeout: 8000 }) : setTimeout(warm, 5000);
    return () => (window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id));
  }, []);

  return (
    <div id="app" className="app" data-view={view} data-live={live ? 'on' : 'off'}>
      <a className="skip-link" href="#main">Skip to the study area</a>
      <Intro deepLink={Boolean(arrivedAt || resetToken)} />
      <div className="frame">
        <Rail onAccount={openAccount} />
        <div className="main-col">
          <TopBar onAccount={openAccount} onSignIn={() => setAuth({ mode: 'login' })} signedIn={signedIn} onSearch={() => setCommand(true)} onTour={() => setTour(true)} />
          <Banner />
          <main id="main" className="workspace" tabIndex={-1}>
            <Suspense fallback={null}><Section /></Suspense>
          </main>
        </div>
      </div>
      <Tabs phone />
      <Toasts />
      <Announcer />
      <CommandMenu open={command} setOpen={setCommand} />
      <Onboarding />
      <CramDialog />
      <WrittenPractice />
      <TwinPaper />
      <CaseTalk />
      <StudyHost />
      <CareDialog />
      {tour && <Tour onClose={() => setTour(false)} />}
      {account && <AccountDialog onClose={() => setAccount(false)} />}
      <AuthDialog request={auth} onClose={() => setAuth(null)} guest={() => { if (!startGuest(signedIn)) setAuth(null); }} />
    </div>
  );
}
