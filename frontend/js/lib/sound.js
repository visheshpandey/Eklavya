// The Sound toggle: a soft page-turn when something flips or opens, and (when on) the option to hear an answer read aloud.
// Remembered in localStorage. Everything is guarded: no audio support just means silence.
const KEY = 'eklavya.sound';

export function loadSound(storage = globalThis.localStorage) {
  try { return storage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function saveSound(on, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, on ? 'on' : 'off'); } catch { /* not remembered */ }
}

export function createSound({ on = true, audio = globalThis } = {}) {
  let enabled = on;
  let context = null;

  /** About a fifth of a second of filtered noise, falling in pitch: paper. */
  function pageTurn() {
    if (!enabled) return;
    try {
      const Ctx = audio.AudioContext || audio.webkitAudioContext;
      if (!Ctx) return;
      context ??= new Ctx();
      if (context.state === 'suspended') context.resume();
      const duration = 0.22, rate = context.sampleRate;
      const buffer = context.createBuffer(1, Math.floor(rate * duration), rate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) { const t = i / data.length; data[i] = (Math.random() * 2 - 1) * (1 - t) ** 2.2 * (t < 0.08 ? t / 0.08 : 1); }
      const source = context.createBufferSource();
      source.buffer = buffer;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass'; filter.Q.value = 0.8;
      filter.frequency.setValueAtTime(3200, context.currentTime);
      filter.frequency.exponentialRampToValueAtTime(900, context.currentTime + duration);
      const gain = context.createGain();
      gain.gain.value = 0.3;
      source.connect(filter).connect(gain).connect(context.destination);
      source.start();
    } catch { /* silence is fine */ }
  }

  function ready() {
    const Ctx = audio.AudioContext || audio.webkitAudioContext;
    if (!Ctx) return null;
    context ??= new Ctx();
    if (context.state === 'suspended') context.resume();
    return context;
  }
  /** Call from a tap (starting the timer): a browser only lets sound start after one, so the bell can ring later. */
  function unlock() { try { ready(); } catch { /* silence is fine */ } }

  /** A soft two-note bell: the focus round or the break is over. */
  function bell() {
    if (!enabled) return;
    try {
      if (!ready()) return;
      for (const [frequency, delay] of [[660, 0], [880, 0.28]]) {
        const tone = context.createOscillator();
        const gain = context.createGain();
        const at = context.currentTime + delay;
        tone.type = 'sine';
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
        tone.connect(gain).connect(context.destination);
        tone.start(at);
        tone.stop(at + 1.5);
      }
    } catch { /* silence is fine */ }
  }

  let noise = null;   // the playing background sound
  function stopAmbient() {
    try { noise?.stop(); } catch { /* already stopped */ }
    noise = null;
  }
  /** Rain or soft noise on a loop while studying: 'rain', 'soft' or null to stop. Chosen on purpose, so the Sound toggle does not block it. */
  function ambient(kind) {
    stopAmbient();
    if (!kind) return false;
    try {
      if (!ready()) return false;
      const rate = context.sampleRate;
      const buffer = context.createBuffer(1, rate * 4, rate);
      const data = buffer.getChannelData(0);
      let low = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        low = (low + 0.02 * white) / 1.02;   // brown noise: soft and deep
        const drop = kind === 'rain' && Math.random() < 0.0007 ? white * 0.9 : 0;
        data[i] = kind === 'rain' ? white * 0.12 + drop : low * 3.5;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = kind === 'rain' ? 4500 : 900;
      const gain = context.createGain();
      gain.gain.value = kind === 'rain' ? 0.35 : 0.3;
      source.connect(filter).connect(gain).connect(context.destination);
      source.start();
      noise = source;
      return true;
    } catch { return false; }
  }

  /** Read text aloud. `force` is for a button the student pressed on purpose: it works even when the Sound toggle is off. */
  function speak(text, lang = 'en-IN', { force = false, onEnd } = {}) {
    if ((!enabled && !force) || !audio.speechSynthesis) return false;
    try {
      audio.speechSynthesis.cancel();
      const utterance = new audio.SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      if (onEnd) utterance.onend = onEnd;
      audio.speechSynthesis.speak(utterance);
      return true;
    } catch { return false; }
  }
  const isSpeaking = () => { try { return Boolean(audio.speechSynthesis?.speaking); } catch { return false; } };
  const stopSpeaking = () => { try { audio.speechSynthesis?.cancel(); } catch { /* nothing playing */ } };

  return {
    isOn: () => enabled,
    set(value) { enabled = Boolean(value); if (!enabled) stopSpeaking(); },
    pageTurn, speak, stopSpeaking, isSpeaking, unlock, bell, ambient,
  };
}
