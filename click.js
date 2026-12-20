'use strict';
// The click of the sliders: a short synthesised tick plus a light vibration where the phone supports it.
window.plannerClick = (() => {
  const KEY = 'planner-2027:sound';
  const OLD = 'planner-2027:quiet'; // an earlier version could only switch the sound off
  let ctx = null;
  let last = 0;

  function tone(ac, at, { from, to, gain, length, type = 'sine' }) {
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length * 0.7);
    amp.gain.setValueAtTime(0.0005, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + 0.002);
    amp.gain.exponentialRampToValueAtTime(0.0005, at + length);
    osc.connect(amp).connect(ac.destination);
    osc.start(at);
    osc.stop(at + length + 0.005);
  }
  function noise(ac, at, { freq, gain, length, filter = 'bandpass' }) {
    const size = Math.ceil(ac.sampleRate * length);
    const buffer = ac.createBuffer(1, size, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / size) ** 3;
    const src = ac.createBufferSource();
    const band = ac.createBiquadFilter();
    const amp = ac.createGain();
    src.buffer = buffer;
    band.type = filter;
    band.frequency.value = freq;
    amp.gain.value = gain;
    src.connect(band).connect(amp).connect(ac.destination);
    src.start(at);
  }
  // k follows the slider position, so the pitch rises a little to the right
  const SOUNDS = {
    thock: (ac, at, k) => {
      tone(ac, at, { from: 430 * k, to: 170 * k, gain: 0.42, length: 0.065 });
      noise(ac, at, { freq: 1100, gain: 0.3, length: 0.008, filter: 'lowpass' });
    },
    wood: (ac, at, k) => {
      tone(ac, at, { from: 820 * k, to: 760 * k, gain: 0.3, length: 0.05 });
      tone(ac, at, { from: 2050 * k, to: 1900 * k, gain: 0.09, length: 0.022 });
    },
    drop: (ac, at, k) => tone(ac, at, { from: 480 * k, to: 1350 * k, gain: 0.26, length: 0.06 }),
    keys: (ac, at, k) => {
      noise(ac, at, { freq: 2300 * k, gain: 0.7, length: 0.01 });
      noise(ac, at + 0.016, { freq: 1500 * k, gain: 0.4, length: 0.014 });
      tone(ac, at, { from: 260, to: 150, gain: 0.16, length: 0.03 });
    }
  };
  function kind() {
    const v = localStorage.getItem(KEY);
    if (v === 'off' || Object.hasOwn(SOUNDS, v)) return v;
    return localStorage.getItem(OLD) === '1' ? 'off' : 'thock';
  }
  const voice = (ac, at, p, name = kind()) => SOUNDS[name](ac, at, 0.92 + 0.2 * p);

  // Browsers allow sound only after a tap or a key press
  function unlock() {
    if (kind() === 'off') return;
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
    kind,
    kinds: [...Object.keys(SOUNDS), 'off'],
    async choose(name) {
      localStorage.setItem(KEY, name);
      localStorage.removeItem(OLD);
      if (name === 'off') return;
      unlock();
      if (ctx && ctx.state !== 'running') await ctx.resume().catch(() => {});
      for (let i = 0; i < 3; i++) if (ctx) voice(ctx, ctx.currentTime + 0.02 + i * 0.13, i / 2, name); // a short preview
    },
    play(p) {
      const now = performance.now();
      if (kind() === 'off' || now - last < 22) return; // a fast swipe should purr, not crackle
      last = now;
      if (navigator.vibrate) navigator.vibrate(5);
      if (ctx && ctx.state === 'running') voice(ctx, ctx.currentTime, p);
    }
  };
})();
