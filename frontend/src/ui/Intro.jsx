// The opening animation: a book opens and flies to the desk on Today. Once per visit, never for a deep link, a first visit, the
// login screen or "reduce motion", and always skippable. The shared intro logic drives the elements drawn here.
import { useEffect, useRef } from 'react';
import { useT } from '../hooks.js';
import { mountIntro } from '../../js/widgets/intro.js';
import { needsLogin } from '../../js/lib/session.js';

export function Intro({ deepLink }) {
  const { t } = useT();
  const intro = useRef(null);
  const skip = useRef(null);
  useEffect(() => {
    mountIntro({
      intro: intro.current, frame: document.querySelector('.frame'), nav: document.getElementById('mtabs'), skip: skip.current,
      getDesk: () => document.getElementById('desk'), reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      deepLink: deepLink || needsLogin() || localStorage.getItem('eklavya.welcome.done') !== '1',
    });
  }, []);
  return (
    <div className="intro" id="intro" ref={intro} hidden role="dialog" aria-label="Opening Eklavya">
      <div className="ibg" />
      <div className="ifly" id="ifly">
        <div className="ibook" aria-hidden="true">
          <div className="iback" />
          <div className="ipage ip3"><span className="mono">{t('pg.chapter')}</span><strong>Your own pace.<br />Your own understanding.</strong><p>{t('pg.tagline')}</p></div>
          <div className="ipage ip2" />
          <div className="ipage ip1" />
          <div className="icover"><div className="f"><span className="mark">e</span><b>eklavya</b><span className="mono">{t('pg.companion')}</span></div><div className="b" /></div>
        </div>
      </div>
      <span className="mono cue">{t('pg.opening')}</span>
      <button className="skip" id="skip" type="button" ref={skip}>{t('pg.skipIntro')}</button>
    </div>
  );
}
