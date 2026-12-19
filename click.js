'use strict';
// The click of the sliders: a short synthesised tick plus a light vibration where the phone supports it.
window.plannerClick = (() => {
  const KEY = 'planner-2027:quiet';
  let ctx = null;
  let last = 0;
  const quiet = () => localStorage.getItem(KEY) === '1';

  // p is the slider position from 0 to 1: the pitch rises a little to the right
  function voice(ac, at, p) {
    const tone = 0.9 + 0.25 * p;
    const body = ac.createOscillator();
    const bodyGain = ac.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(1900 * tone, at);
    body.frequency.exponentialRampToValueAtTime(850 * tone, at + 0.02);
    bodyGain.gain.setValueAtTime(0.16, at);
    bodyGain.gain.exponentialRampToValueAtTime(0.0005, at + 0.035);
    body.connect(bodyGain).connect(ac.destination);
    body.start(at);
    body.stop(at + 0.04);
    const size = Math.ceil(ac.sampleRate * 0.006);
    const buffer = ac.createBuffer(1, size, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / size) ** 3;
    const snap = ac.createBufferSource();
    const band = ac.createBiquadFilter();
    const snapGain = ac.createGain();
    snap.buffer = buffer;
    band.type = 'bandpass';
    band.frequency.value = 3600 * tone;
    snapGain.gain.value = 0.3;
    snap.connect(band).connect(snapGain).connect(ac.destination);
    snap.start(at);
  }

  // Browsers allow sound only after a tap or a key press
  function unlock() {
    if (quiet()) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!ctx) {
      try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* keeps the default */ } // do not stop the user's music
      ctx = new Ctx({ latencyHint: 'interactive' });
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) document.addEventListener(type, unlock, { capture: true, passive: true });

  return {
    voice,
    quiet,
    setQuiet(on) { if (on) localStorage.setItem(KEY, '1'); else { localStorage.removeItem(KEY); unlock(); } },
    play(p) {
      const now = performance.now();
      if (quiet() || now - last < 22) return; // a fast swipe should purr, not crackle
      last = now;
      if (navigator.vibrate) navigator.vibrate(5);
      if (ctx && ctx.state === 'running') voice(ctx, ctx.currentTime, p);
    }
  };
})();
