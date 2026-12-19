'use strict';
// Password field animation. Uses only the length of the password, never its text.
// scatter: the field is drawn back like a bowstring and throws its dots. dance: the dots circle into a check mark.
window.passFx = (() => {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const PINK = '#ff4fa8';
  const RED = '#ff8f9c';
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const part = (t, from, to) => clamp((t - from) / (to - from));
  const inOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
  const out = (x) => 1 - (1 - x) ** 3;
  const mix = (a, b, k) => a + (b - a) * k;
  let stop = () => {};

  // Calls draw(ctx, ms) each frame until it returns false or the dialog goes away
  function play(dlg, draw, done) {
    stop();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.className = 'passfx';
    canvas.setAttribute('aria-hidden', 'true');
    dlg.append(canvas);
    let frame;
    let start;
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      cancelAnimationFrame(frame);
      canvas.remove();
      dlg.removeEventListener('close', end);
      done();
    };
    stop = end;
    dlg.addEventListener('close', end);
    const step = (now) => {
      if (!canvas.isConnected) { end(); return; }
      start ??= now;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (draw(ctx, now - start) === false) end(); else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  // Where the browser draws the dots of this field, relative to its left edge
  function dotsOf(input) {
    const css = getComputedStyle(input);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const pitch = Math.max(5, ctx.measureText('•').width);
    const left = parseFloat(css.paddingLeft) + parseFloat(css.borderLeftWidth);
    const fit = Math.floor((input.clientWidth - left * 2) / pitch);
    const n = Math.min(input.value.length, fit);
    return { r: Math.min(3.2, pitch * 0.36), xs: Array.from({ length: n }, (_, i) => left + pitch * (i + 0.5)), sunk: css.backgroundColor, radius: parseFloat(css.borderTopLeftRadius) };
  }
  function dot(ctx, x, y, r, color, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function scatter(input) {
    if (calm.matches || !input.value) return;
    const { xs, r, sunk, radius } = dotsOf(input);
    const PULL = 420;
    const DEPTH = 30;
    let flying = null;
    let last = 0;
    let shown = false;
    const reveal = () => {
      if (shown) return;
      shown = true;
      input.classList.remove('drawn');
      input.removeEventListener('input', reveal);
    };
    input.classList.add('drawn');
    play(input.closest('dialog'), (ctx, t) => {
      const b = input.getBoundingClientRect();
      const after = (t - PULL) / 1000;
      const depth = after < 0 ? DEPTH * out(t / PULL) + Math.sin(t / 14) * 1.2 * (t / PULL) : DEPTH * Math.cos(after * 34) * Math.exp(-after * 7);
      const sag = (x) => { const k = clamp(x / b.width); return 4 * k * (1 - k) * depth; };
      if (!shown) {
        const { left: x, top: y, right: x2, bottom: y2, width: w } = b;
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.quadraticCurveTo(x + w / 2, y + depth * 2, x2 - radius, y);
        ctx.quadraticCurveTo(x2, y, x2, y + radius);
        ctx.lineTo(x2, y2 - radius);
        ctx.quadraticCurveTo(x2, y2, x2 - radius, y2);
        ctx.quadraticCurveTo(x + w / 2, y2 + depth * 2, x + radius, y2);
        ctx.quadraticCurveTo(x, y2, x, y2 - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.fillStyle = sunk;
        ctx.fill();
        ctx.strokeStyle = RED;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (after < 0) {
        for (const x of xs) dot(ctx, b.left + x, b.top + b.height / 2 + sag(x), r, '#fff');
        return true;
      }
      if (!flying) {
        input.value = '';
        input.addEventListener('input', reveal); // typing again brings the real field back at once
        flying = xs.map((x, i) => {
          // a full fan from left to right, shuffled a little so that it does not look drawn
          const a = -Math.PI * (0.96 - 0.92 * ((i + 0.5) / xs.length)) + (Math.random() - 0.5) * 0.5;
          const v = 520 + Math.random() * 520;
          return { x: b.left + x, y: b.top + b.height / 2 + sag(x), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, r: r * (1 + Math.random() * 0.5) };
        });
        last = t;
      }
      const dt = Math.min(0.032, (t - last) / 1000);
      last = t;
      for (const p of flying) {
        p.vy += 1500 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if ((p.x < p.r && p.vx < 0) || (p.x > ctx.canvas.clientWidth - p.r && p.vx > 0)) p.vx *= -0.6;
        ctx.globalAlpha = 1 - part(after, 0.75, 1.25);
        ctx.strokeStyle = '#fff';
        ctx.lineCap = 'round';
        ctx.lineWidth = p.r * 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.014, p.y - p.vy * 0.014 + 0.01);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (after > 0.65) reveal();
      return after < 1.25;
    }, reveal);
  }

  // Resolves when the check mark has been shown
  function dance(input) {
    const form = input.closest('form');
    if (calm.matches || !input.value || !form.closest('dialog[open]')) return Promise.resolve();
    const dlg = form.closest('dialog');
    const { xs, r } = dotsOf(input);
    const field = input.getBoundingClientRect();
    const n = Math.max(8, Math.min(xs.length, 18));
    const from = Array.from({ length: n }, (_, i) => ({ x: field.left + xs[i % xs.length], y: field.top + field.height / 2 }));
    const R = 54;
    const CHECK = [[-22, 2], [-7, 17], [23, -15]];
    const legs = [Math.hypot(15, 15), Math.hypot(30, 32)];
    const onCheck = (k) => {
      const s = k * (legs[0] + legs[1]);
      const i = s <= legs[0] ? 0 : 1;
      const q = i ? (s - legs[0]) / legs[1] : s / legs[0];
      return [mix(CHECK[i][0], CHECK[i + 1][0], q), mix(CHECK[i][1], CHECK[i + 1][1], q)];
    };
    const inner = Math.ceil(n / 2); // every second dancer leaves the ring for the check mark
    form.inert = true;
    form.classList.add('leaving');
    return new Promise((resolve) => {
      play(dlg, (ctx, t) => {
        const box = dlg.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        const turn = inOut(part(t, 150, 1750)) * Math.PI * 3.5;
        const close = inOut(part(t, 1150, 1700));
        const lock = part(t, 1650, 1950);
        const pop = 1 + Math.sin(part(t, 1800, 2100) * Math.PI) * 0.09;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(pop, pop);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // each dancer pulls an arc behind it until the arcs meet
        if (close > 0) {
          if (lock > 0) dot(ctx, 0, 0, R, PINK, 0.2 * lock);
          ctx.strokeStyle = PINK;
          ctx.lineWidth = mix(2, 5, close);
          for (let i = 0; i < n; i++) {
            const a = turn + (i / n) * Math.PI * 2 - Math.PI / 2;
            ctx.beginPath();
            ctx.arc(0, 0, R, a - (Math.PI * 2 / n) * close, a);
            ctx.stroke();
          }
        }
        if (lock > 0) {
          const k = out(lock);
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(...CHECK[0]);
          if (k > legs[0] / (legs[0] + legs[1])) ctx.lineTo(...CHECK[1]);
          ctx.lineTo(...onCheck(k));
          ctx.stroke();
        }
        for (let i = 0; i < n; i++) {
          const come = inOut(part(t, i * 18, 520 + i * 18));
          const a = turn + (i / n) * Math.PI * 2 - Math.PI / 2;
          const step = Math.abs(Math.sin(t / 95 + (i % 2) * Math.PI / 2)) * 9 * part(t, 400, 650) * (1 - part(t, 1050, 1300));
          let x = Math.cos(a) * (R + step);
          let y = Math.sin(a) * (R + step);
          let size = mix(r, 4.6, come);
          let alpha = 1 - part(t, 1600, 1750);
          if (i % 2 === 0) {
            const go = inOut(part(t, 1150, 1700));
            const [tx, ty] = onCheck(i / 2 / (inner - 1));
            x = mix(x, tx, go);
            y = mix(y, ty, go);
            size = mix(size, 3.5, go);
            alpha = 1 - part(t, 1850, 1950);
          }
          dot(ctx, mix(from[i].x - cx, x, come), mix(from[i].y - cy, y, come), size, '#fff', alpha * (i < xs.length ? 1 : come));
        }
        ctx.restore();
        return t < 2500;
      }, resolve);
    });
  }

  return { scatter, dance };
})();
