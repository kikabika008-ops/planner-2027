'use strict';
(() => {
  const YEAR = 2027;
  const FIRST = '2026-12-01';
  const LAST = `${YEAR}-12-31`;
  const cloud = window.plannerCloud;
  const LANGS = ['uk', 'ru', 'en'];
  const LOCALES = { uk: 'uk-UA', ru: 'ru-RU', en: 'en-GB' };
  const CURRENCIES = ['₴', '$', '€', 'zł', 'Br', '₽'];
  const STAGES = ['lead', 'talk', 'work', 'paid'];
  const STAGE_NAME = { lead: 'sLead', talk: 'sTalk', work: 'sWork', paid: 'sPaid' };
  const DURATIONS = [30, 60, 90, 120, 180, 240];
  const FOCUS = { min: 5, max: 90, step: 5 };
  const AREAS = Object.keys(window.PLANNER_AREAS);
  const VIEWS = ['today', 'week', 'goals', 'orders', 'year', 'balance'];

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

  /* ---------- dates ---------- */

  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(parseIso(s)) === s;
  const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const inRange = (s) => isDate(s) && s >= FIRST && s <= LAST;
  const daysIn = (m) => new Date(YEAR, m, 0).getDate();
  const key = (m, d) => `${YEAR}-${pad(m)}-${pad(d)}`;
  const shift = (k, n) => { const d = parseIso(k); d.setDate(d.getDate() + n); return iso(d); };
  const weekday = (k) => (parseIso(k).getDay() + 6) % 7;
  const weekOf = (k) => Array.from({ length: 7 }, (_, i) => shift(k, i - weekday(k)));
  const today = () => { const k = iso(new Date()); return k < FIRST ? FIRST : k > LAST ? LAST : k; };
  const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const toTime = (n) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;

  /* ---------- text ---------- */

  const tr = (list) => list[LANGS.indexOf(state.lang)];
  const t = (k, vars = {}) => tr(window.PLANNER_TEXT[k]).replace(/\{(\w+)\}/g, (_, v) => vars[v]);
  const fmtDate = (s, o) => new Intl.DateTimeFormat(LOCALES[state.lang], o).format(parseIso(s));
  const longDate = (k) => fmtDate(k, { day: 'numeric', month: 'long' });
  const shortDate = (k) => fmtDate(k, { day: 'numeric', month: 'short' });
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const monthName = (m) => cap(fmtDate(key(m, 1), { month: 'long' }));
  const num = (n) => new Intl.NumberFormat(LOCALES[state.lang], { maximumFractionDigits: 2 }).format(n);
  const round2 = (n) => Math.round(n * 100) / 100;
  const val = (n, g) => (g.type === 'money' ? `${num(n)}\u00a0${g.unit}` : num(n));
  const fmtDur = (n) => (n < 60 ? t('min', { n }) : t('hour', { n: num(n / 60) }));
  const parseNum = (s) => {
    const clean = String(s).replace(/\s/g, '').replace(',', '.');
    const n = clean === '' ? NaN : Number(clean);
    return Number.isFinite(n) ? n : null;
  };

  /* ---------- state ---------- */

  const newGoal = (g) => ({ id: uid(), type: 'steps', seed: '', title: '', target: null, unit: '₴', due: LAST, entries: [], steps: [], ...g });
  function fresh() {
    const guess = (navigator.language || 'ru').slice(0, 2);
    return {
      v: 2, lang: LANGS.includes(guess) ? guess : 'ru', name: '', timer: null, focusLen: 25,
      goals: [newGoal({ type: 'money', seed: 'license' }), newGoal({ type: 'count', seed: 'orders' })],
      orders: [], wheel: {}, habits: [], days: {}
    };
  }
  const blankDay = () => ({ tasks: [], habits: [], note: '', sleep: null, water: 0, focus: 0 });

  // Rebuilds a state object from untrusted JSON; returns null when it is not planner data.
  function normalise(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.goals) || !raw.days || typeof raw.days !== 'object') return null;
    const str = (x) => (typeof x === 'string' ? x : '');
    const arr = (x) => (Array.isArray(x) ? x.filter((i) => i && typeof i === 'object') : []);
    const pos = (x) => (Number.isFinite(x) && x > 0 ? x : 0);
    const one = (x, list, other) => (list.includes(x) ? x : other);
    const items = (x) => arr(x).map((i) => ({ id: str(i.id) || uid(), t: str(i.t), done: !!i.done }));
    const days = {};
    for (const [k, d] of Object.entries(raw.days)) {
      if (!inRange(k) || !d || typeof d !== 'object') continue;
      days[k] = {
        tasks: arr(d.tasks).map((x) => ({ id: str(x.id) || uid(), t: str(x.t), done: !!x.done, time: isTime(x.time) ? x.time : '', dur: one(x.dur, DURATIONS, 60) })),
        habits: Array.isArray(d.habits) ? d.habits.filter((h) => typeof h === 'string') : [],
        note: str(d.note),
        sleep: d.sleep && isTime(d.sleep.from) && isTime(d.sleep.to) ? { from: d.sleep.from, to: d.sleep.to } : null,
        water: Math.min(20, Math.floor(pos(d.water))),
        focus: Math.floor(pos(d.focus))
      };
    }
    const wheel = {};
    for (const a of AREAS) if (raw.wheel && pos(raw.wheel[a])) wheel[a] = clamp(Math.round(raw.wheel[a]), 1, 10);
    const tm = raw.timer;
    return {
      v: 2, lang: one(raw.lang, LANGS, 'ru'), name: str(raw.name).slice(0, 40),
      timer: tm && Number.isFinite(tm.end) && pos(tm.mins) && inRange(tm.day) ? { end: tm.end, mins: tm.mins, day: tm.day } : null,
      focusLen: clamp(Math.round(pos(raw.focusLen) / FOCUS.step) * FOCUS.step || 25, FOCUS.min, FOCUS.max),
      goals: arr(raw.goals).map((g) => ({
        id: str(g.id) || uid(), type: one(g.type, ['money', 'count', 'steps'], 'count'), seed: one(g.seed, ['license', 'orders'], ''),
        title: str(g.title), target: pos(g.target) || null, unit: one(g.unit, CURRENCIES, CURRENCIES[0]), due: isDate(g.due) ? g.due : LAST,
        entries: arr(g.entries).filter((e) => Number.isFinite(e.v)).map((e) => ({ id: str(e.id) || uid(), v: e.v, note: str(e.note), date: isDate(e.date) ? e.date : today(), ref: str(e.ref) })),
        steps: items(g.steps)
      })),
      orders: arr(raw.orders).map((o) => ({ id: str(o.id) || uid(), t: str(o.t), contact: str(o.contact), sum: pos(o.sum), due: isDate(o.due) ? o.due : '', status: one(o.status, STAGES, 'lead') })),
      wheel, habits: arr(raw.habits).map((h) => ({ id: str(h.id) || uid(), t: str(h.t) })), days
    };
  }

  function load() {
    try { return normalise(JSON.parse(localStorage.getItem(cloud.key()))) || fresh(); } catch { return fresh(); }
  }
  function save() {
    if (undoState) hideToast(); // a later edit must not be lost by undoing an older one
    persist();
    cloud.changed();
  }
  function persist() {
    try { localStorage.setItem(cloud.key(), JSON.stringify(state)); } catch { toast(t('noSave')); }
  }
  let undoState = null;
  cloud.init({
    normalise,
    state: () => state,
    // Typed text or an open dialog would be lost by a redraw
    busy: () => sliding || dlg.open || document.activeElement?.id === 'note' || $$('#view form .field').some((x) => x.value),
    replace(next) { if (undoState) hideToast(); state = normalise({ ...next, lang: state.lang, timer: state.timer }); persist(); render(); },
    open(next) {
      const { lang } = state;
      hideToast();
      state = next ? normalise({ ...next, lang, timer: null }) : load();
      state.lang = lang;
      persist();
      render();
    },
    onStatus() { const el = $('#syncState'); if (el) el.textContent = syncText(); }
  });
  let state = load();

  const dayData = (k) => state.days[k] || blankDay();
  function editDay(k, fn) {
    const d = state.days[k] || (state.days[k] = blankDay());
    fn(d);
    if (!d.tasks.length && !d.habits.length && !d.note && !d.sleep && !d.water && !d.focus) delete state.days[k];
  }
  const addTask = (k, x) => editDay(k, (d) => d.tasks.push({ id: uid(), done: false, time: '', dur: 60, ...x }));
  function findTask(id) {
    for (const [k, d] of Object.entries(state.days)) {
      const task = d.tasks.find((x) => x.id === id);
      if (task) return { k, task };
    }
    return null;
  }
  function placeTask(id, k, changes = {}) {
    const hit = findTask(id);
    if (!hit || !inRange(k)) return;
    Object.assign(hit.task, changes);
    if (hit.k === k) return;
    editDay(hit.k, (d) => { d.tasks = without(d.tasks, id); });
    editDay(k, (d) => { d.tasks.push(hit.task); });
  }
  const byTime = (list) => list.slice().sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));

  // 0 empty, 1 has entries, 2 partly done, 3 all tasks done
  function level(k) {
    const d = state.days[k];
    if (!d) return 0;
    const done = d.tasks.filter((x) => x.done).length;
    if (d.tasks.length && done === d.tasks.length) return 3;
    return done || d.habits.length ? 2 : 1;
  }
  const goalTitle = (g) => g.title || (g.seed ? t(g.seed === 'orders' ? 'orders1' : g.seed) : '');
  function progress(g) {
    const have = g.type === 'steps' ? g.steps.filter((s) => s.done).length : round2(g.entries.reduce((a, e) => a + e.v, 0));
    const need = g.type === 'steps' ? g.steps.length : g.target;
    return { have, need, pct: need ? clamp(Math.floor((have / need) * 100), 0, 100) : 0 };
  }
  function dayPct(k) {
    const d = dayData(k);
    const habits = state.habits.filter((h) => d.habits.includes(h.id)).length;
    const all = d.tasks.length + state.habits.length;
    const done = d.tasks.filter((x) => x.done).length + habits;
    return { all, done, pct: all ? Math.round((done / all) * 100) : 0 };
  }
  const sleepMin = (s) => (s ? (toMin(s.to) - toMin(s.from) + 1440) % 1440 : 0);
  function streak(id, k) {
    let n = 0;
    let day = dayData(k).habits.includes(id) ? k : shift(k, -1);
    while (dayData(day).habits.includes(id)) { n++; day = shift(day, -1); }
    return n;
  }
  const moneyGoal = () => state.goals.find((g) => g.seed === 'license' && g.type === 'money') || state.goals.find((g) => g.type === 'money');
  const orderGoal = () => state.goals.find((g) => g.seed === 'orders' && g.type === 'count');
  const orderUnit = () => { const g = moneyGoal(); return g ? g.unit : CURRENCIES[0]; };

  /* ---------- small pieces of markup ---------- */

  const PATHS = {
    today: '<path d="m5 10.500 3.500 3.500L15 7"/>',
    week: '<rect x="3.500" y="4.500" width="13" height="12" rx="2.500"/><path d="M3.500 8.500h13M7 2.800v3M13 2.800v3"/>',
    goals: '<path d="M5 17V3.500h9.500L12.500 7l2 3.500H5"/>',
    orders: '<rect x="3" y="6.500" width="14" height="9.500" rx="2.500"/><path d="M7.500 6.500V4.800c0-.7.6-1.300 1.300-1.300h2.400c.7 0 1.300.6 1.300 1.300v1.700M3 10.500h14"/>',
    year: '<circle cx="10" cy="10" r="3.200"/><path d="M10 2.500v1.700M10 15.800v1.700M2.500 10h1.700M15.800 10h1.700M4.700 4.700l1.200 1.200M14.100 14.100l1.200 1.200M15.300 4.700l-1.200 1.200M5.900 14.100l-1.200 1.200"/>',
    balance: '<circle cx="10" cy="10" r="7"/><path d="M10 3v14M3 10h14"/>',
    settings: '<path d="M3 6h7M14 6h3M3 14h3M10 14h7"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="14" r="2"/>',
    sleep: '<path d="M16.500 11.800A7 7 0 0 1 8.200 3.500a7 7 0 1 0 8.300 8.300Z"/>',
    water: '<path d="M10 2.800c3 3.400 5 6 5 8.700a5 5 0 0 1-10 0c0-2.700 2-5.300 5-8.700Z"/>',
    focus: '<circle cx="10" cy="11" r="6"/><path d="M10 8v3l2 1.500M8 2.500h4"/>',
    habits: '<path d="M16 10a6 6 0 1 1-1.800-4.200M16 3v3.500h-3.500"/>',
    note: '<path d="M4 16l.8-3.500L13 4.300a1.600 1.600 0 0 1 2.300 0l.4.4a1.600 1.600 0 0 1 0 2.300L7.500 15.200 4 16Z"/>',
    step: '<path d="M4 16h4v-4h4V8h4V4"/>',
    out: '<path d="M5 15 15 5M7 5h8v8"/>',
    right: '<path d="M4 10h12M11 5l5 5-5 5"/>',
    brain: '<path d="M10 4.200A2.700 2.700 0 0 0 5 5.300 2.800 2.800 0 0 0 3.500 10 2.900 2.900 0 0 0 5.600 14.800 2.500 2.500 0 0 0 10 15.500V4.200Zm0 0a2.700 2.700 0 0 1 5 1.100 2.800 2.800 0 0 1 1.500 4.700 2.900 2.900 0 0 1-2.100 4.800 2.500 2.500 0 0 1-4.400.7M7 8.500c.9 0 1.600.6 1.600 1.500M13 8.500c-.9 0-1.600.6-1.600 1.500"/>'
  };
  const svg = (n) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.600" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[n]}</svg>`;
  const title = (text, extra = '') => `<div class="ptitle"><h2>${esc(text)}</h2>${extra}</div>`;
  const ico = (act, id, label, body, goal = '') => `<button class="icon" data-act="${act}" data-id="${esc(id)}" data-goal="${esc(goal)}" aria-label="${esc(label)}" title="${esc(label)}">${body}</button>`;
  const delBtn = (act, id, goal) => ico(act, id, t('del'), '×', goal);
  const check = (act, id, on, text, extra = '') =>
    `<button class="check" data-act="${act}" data-id="${esc(id)}" aria-pressed="${on}"><span class="tick" aria-hidden="true">✓</span><span class="ctext">${esc(text)}</span>${extra}</button>`;
  const adder = (form, label, id = '') =>
    `<form class="inline" data-form="${form}" data-id="${esc(id)}"><input class="field" id="${form}${esc(id)}" name="t" maxlength="200" autocomplete="off" placeholder="${t(label)}" aria-label="${t(label)}"><button class="btn soft">${t('add')}</button></form>`;
  const options = (list, sel, label) => list.map((v) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(label ? label(v) : v)}</option>`).join('');

  const shown = {}; // last drawn value per ring, so it animates from there
  const ring = (id, pct, inner, cls = '') =>
    `<div class="orb ${cls}" data-ring="${esc(id)}" data-to="${pct}" style="--p:${shown[id] ?? 0}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="track" cx="60" cy="60" r="55"/><circle class="arc" cx="60" cy="60" r="55" pathLength="100"/></svg><div class="ball">${inner}</div></div>`;

  /* ---------- today ---------- */

  function greeting() {
    const h = new Date().getHours();
    const g = t(h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening');
    return state.name ? `${g}, ${state.name}` : g;
  }
  function yearLine() {
    const now = new Date();
    const n = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(YEAR, 0, 1)) / 864e5);
    return n < 0 ? t('toStart', { n: -n }) : n < 365 ? t('dayOf', { n: n + 1 }) : '';
  }
  const sleepText = (n) => `${Math.floor(n / 60)}<u>${t('h')}</u>${n % 60 ? `${pad(n % 60)}<u>${t('m')}</u>` : ''}`;

  function overdueTasks(k) {
    if (k !== today()) return [];
    return Object.keys(state.days).filter((d) => d < k && d >= shift(k, -30)).sort()
      .flatMap((d) => state.days[d].tasks.filter((x) => !x.done).map((x) => x.id));
  }

  function tasksCard(k) {
    const d = dayData(k);
    const late = overdueTasks(k);
    const done = d.tasks.filter((x) => x.done).length;
    const rows = byTime(d.tasks).sort((a, b) => a.done - b.done).map((x) =>
      `<li>${check('task', x.id, x.done, x.t, x.time ? `<span class="tag">${x.time}</span>` : '')}${!x.done && k < LAST ? ico('tomorrow', x.id, t('toTomorrow'), svg('right')) : ''}${ico('editTask', x.id, t('edit'), svg('note'))}</li>`).join('');
    const banner = late.length ? `<div class="late"><span>${t('overdue', { n: late.length })}</span><button class="btn soft" data-act="pull">${t('pullToday')}</button></div>` : '';
    return `<section class="panel c-sun">${title(t('tasks'), d.tasks.length ? `<span class="meta">${t('doneOf', { a: done, b: d.tasks.length })}</span>` : '')}${banner}${rows ? `<ul class="rows">${rows}</ul>` : `<p class="empty">${t('noTasks')}</p>`}${adder('task', 'newTask')}</section>`;
  }

  function stepsCard(k) {
    const names = dayData(k).tasks.map((x) => x.t);
    const rows = state.goals.map((g) => {
      const s = g.steps.find((x) => !x.done);
      if (!s) return '';
      const on = names.includes(s.t);
      return `<li><div class="two-line"><b>${esc(s.t)}</b><span>${esc(goalTitle(g))}</span></div><button class="btn soft" data-act="planStep" data-id="${esc(s.id)}" data-goal="${esc(g.id)}" ${on ? 'disabled' : ''}>${t(on ? 'inPlan' : 'toPlan')}</button></li>`;
    }).join('');
    return rows ? `<section class="panel c-white">${title(t('stepsT'))}<ul class="rows">${rows}</ul></section>` : '';
  }

  function habitsCard(k) {
    const week = weekOf(k);
    const rows = state.habits.map((h) => `<li class="habit"><div class="two-line"><b>${esc(h.t)}</b><span>${t('streak', { n: streak(h.id, k) })}</span></div><div class="wk">${week.map((w) =>
      `<button class="${w === k ? 'cur' : ''}" data-act="habit" data-id="${esc(h.id)}|${w}" aria-pressed="${dayData(w).habits.includes(h.id)}" aria-label="${esc(`${h.t}, ${longDate(w)}`)}" ${inRange(w) ? '' : 'disabled'}>${esc(fmtDate(w, { weekday: 'short' }).slice(0, 2))}</button>`).join('')}</div>${delBtn('delHabit', h.id)}</li>`).join('');
    return `<section class="panel c-ink">${title(t('habits'))}${rows ? `<ul class="rows">${rows}</ul>` : `<p class="empty">${t('noHabits')}</p>`}${adder('habit', 'newHabit')}</section>`;
  }

  /* ---------- sliders ---------- */

  let sliding = false; // a redraw would take the slider out of the user's hand
  const hhmm = (n) => `${pad(Math.floor(n / 60) % 24)}:${pad(n % 60)}`;
  const place = (el) => (el.value - el.min) / (el.max - el.min || 1);
  function slider(id, { min, max, step = 1, value, name, says = '', extra = '', marks = (max - min) / step }) {
    return `<span class="slidebox"><input type="range" class="slide" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${esc(name)}" ${says ? `aria-valuetext="${esc(says)}"` : ''} style="--p:${(value - min) / (max - min)};--n:${marks}" ${extra}></span>`;
  }
  // Time axes of the sliders: first minute, length, and where the thumb rests while no time is set
  const AXES = { slFrom: { start: 1080, span: 840, rest: 1380, name: 'bed' }, slTo: { start: 180, span: 840, rest: 420, name: 'wake' }, tkTime: { start: 360, span: 1065, name: 'time' } };
  function timeSlider(id, time) {
    const axis = AXES[id];
    const from = (start, m) => (m - start + 1440) % 1440;
    // a time typed by hand outside the usual hours gets the whole day
    const { start, span } = time && from(axis.start, toMin(time)) > axis.span ? { start: 0, span: 1425 } : axis;
    const none = axis.rest === undefined; // the leftmost stop of this slider means "no time"
    const value = time ? Math.min(span, Math.round(from(start, toMin(time)) / 15) * 15) : none ? -15 : from(start, axis.rest);
    return slider(`${id}S`, { min: none ? -15 : 0, max: span, step: 15, value, name: t(axis.name), says: time || t(none ? 'allDay' : 'slNone'), marks: (span + (none ? 15 : 0)) / 60, extra: `data-time="${id}" data-start="${start}"${time ? '' : ' data-unset'}` });
  }
  const timeSet = (id, time, name = '') => `<div class="tset"><label for="${id}">${t(AXES[id].name)}</label><input class="field" type="time" id="${id}" ${name && `name="${name}"`} value="${time}">${timeSlider(id, time)}</div>`;
  const slideTime = (el) => (el.value < 0 ? '' : hhmm((Number(el.dataset.start) + Number(el.value)) % 1440));

  // Shows the new value while the thumb is still moving; the change event saves it
  const LIVE = {
    water: (n) => { $('#waterFill').style.height = `${clamp(n / 8, 0, 1) * 100}%`; $('#waterNum').textContent = n; },
    focusLen: (n) => { $('#clock').textContent = `${n}:00`; return t('min', { n }); },
    tkDur: (n) => { const s = fmtDur(DURATIONS[n]); $('#durOut').textContent = s; return s; }
  };
  function slide(el) {
    const p = place(el);
    el.style.setProperty('--p', p);
    window.plannerClick.play(p);
    if (el.dataset.area) el.closest('li').querySelector('b').textContent = Number(el.value) || '–';
    if (LIVE[el.id]) { const says = LIVE[el.id](Number(el.value)); if (says) el.setAttribute('aria-valuetext', says); }
    if (!el.dataset.time) return;
    const time = slideTime(el);
    $(`#${el.dataset.time}`).value = time;
    el.toggleAttribute('data-unset', !time);
    el.setAttribute('aria-valuetext', time || t('allDay'));
    if (el.dataset.time === 'tkTime') return;
    for (const id of ['slFrom', 'slTo']) {
      const other = $(`#${id}`);
      if (!other.value) { other.value = slideTime($(`#${id}S`)); $(`#${id}S`).removeAttribute('data-unset'); }
    }
    $('#slFace').innerHTML = sleepFace(sleepMin({ from: $('#slFrom').value, to: $('#slTo').value }));
  }

  function sleepFace(n) {
    const at = (v) => clamp((v - 240) / 420, 0, 1); // the dial runs from 4 to 11 hours
    const ticks = Array.from({ length: 43 }, (_, i) => {
      const a = Math.PI * (1 - i / 42);
      const p = (r) => `${(110 + r * Math.cos(a)).toFixed(1)} ${(108 - r * Math.sin(a)).toFixed(1)}`;
      return `<path class="${n && i / 42 <= at(n) ? 'on' : ''}" d="M${p(74)} L${p(i % 6 ? 92 : 98)}"/>`;
    }).join('');
    const a = Math.PI * (1 - at(n));
    const needle = n ? `<path class="needle" d="M110 108 L${110 + 66 * Math.cos(a)} ${108 - 66 * Math.sin(a)}"/>` : '';
    const word = !n ? 'slNone' : n < 360 ? 'slLow' : n < 420 ? 'slMid' : n <= 570 ? 'slGood' : 'slLong';
    return `<svg class="gauge" viewBox="0 0 220 116" aria-hidden="true">${ticks}${needle}</svg>
      ${n ? `<p class="mid"><span class="big">${sleepText(n)}</span> <span class="pill">${t(word)}</span></p>` : `<p class="empty mid">${t(word)}</p>`}`;
  }
  function sleepCard(d) {
    const { from, to } = d.sleep || { from: '', to: '' };
    return `<section class="panel c-night">${title(t('sleep'))}<div id="slFace">${sleepFace(sleepMin(d.sleep))}</div>${timeSet('slFrom', from)}${timeSet('slTo', to)}</section>`;
  }

  function waterCard(d) {
    return `<section class="panel c-sky">${title(t('water'))}<div class="water"><div class="glass"><i id="waterFill" style="height:${clamp(d.water / 8, 0, 1) * 100}%"></i></div><div><p class="big" id="waterNum">${d.water}</p><p class="hint">${t('glasses')}</p></div></div>
      ${slider('water', { min: 0, max: Math.max(8, d.water), value: d.water, name: t('water') })}
      <div class="acts"><button class="btn soft" data-act="water" data-id="1">${t('glass')}</button><button class="btn bare" data-act="water" data-id="-1" ${d.water ? '' : 'disabled'}>${t('minus')}</button></div></section>`;
  }

  const clockText = () => { const s = Math.max(0, Math.ceil((state.timer.end - Date.now()) / 1000)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const timerPct = () => clamp(100 - (state.timer.end - Date.now()) / (state.timer.mins * 600), 0, 100);
  function focusCard(d) {
    const on = !!state.timer;
    const face = `<span class="big" id="clock">${on ? clockText() : `${state.focusLen}:00`}</span>`;
    if (on) shown.focus = timerPct().toFixed(1); else shown.focus = 0;
    return `<section class="panel c-green">${title(t('focus'), `<span class="meta">${t('focusP', { n: d.focus })}</span>`)}${ring('focus', shown.focus, face, 'flat')}
      ${on ? '' : slider('focusLen', { ...FOCUS, value: state.focusLen, name: t('focus'), says: t('min', { n: state.focusLen }) })}
      <button class="btn ${on ? 'soft' : ''} wide" data-act="${on ? 'stopFocus' : 'startFocus'}">${t(on ? 'stop' : 'start')}</button></section>`;
  }

  function viewToday(k) {
    const d = dayData(k);
    const isToday = k === today();
    const { all, done, pct } = dayPct(k);
    const mg = moneyGoal();
    const n = sleepMin(d.sleep);
    const date = cap(fmtDate(k, { weekday: 'long', day: 'numeric', month: 'long' }));
    const stat = (value, label) => `<li><span>${esc(label)}</span><b>${value}</b></li>`;
    shown.day ??= 0;
    const line = yearLine();
    return `<section class="head"><h1>${esc(isToday ? greeting() : date)}</h1><button class="icon mset" data-act="settings" aria-label="${t('settings')}">${svg('settings')}</button>
        <div class="orb moon" data-ring="day" data-to="${pct}" style="--p:${shown.day}"><b class="big">${pct}%</b><span class="dbar" aria-hidden="true"><i></i></span></div>
        <div class="info">${isToday ? `<h2>${esc(date)}</h2>` : ''}${line && isToday ? `<p>${line}</p>` : ''}
        <ul class="facts">${all ? stat(`${done}/${all}`, t('tasks')) : ''}${stat(n ? sleepText(n) : '–', t('sleep'))}${stat(`${d.water}/8`, t('water'))}${stat(`${d.focus}<u>${t('m')}</u>`, t('focus'))}${mg ? stat(`${progress(mg).pct}%`, goalTitle(mg)) : ''}</ul>
        <div class="acts">${ico('day', shift(k, -1), t('prev'), '‹')}${ico('day', shift(k, 1), t('next'), '›')}${isToday ? '' : `<button class="btn soft" data-act="day" data-id="${today()}">${t('backToday')}</button>`}${cloud.enabled && !cloud.login() && isToday ? `<button class="btn soft" data-act="signIn">${t('signIn')}</button>` : ''}</div></div></section>
      <button class="dump" data-act="dump"><b>${t('dumpT')}</b>${svg('out')}<span>${t('dumpP')}</span></button>
      <div class="cols"><div>${tasksCard(k)}${stepsCard(k)}${habitsCard(k)}<section class="panel c-white">${title(t('note'))}<textarea class="field" id="note" aria-label="${t('note')}" placeholder="${t('noteHint')}">${esc(d.note)}</textarea></section></div>
      <div>${sleepCard(d)}${waterCard(d)}${focusCard(d)}</div></div>`;
  }

  /* ---------- week ---------- */

  const wide = window.matchMedia('(min-width: 861px)');
  const HOUR = 44;
  function navBar(text, prev, next, extra = '') {
    const b = (to, label, sign) => `<button class="icon" data-act="go" data-id="${to || ''}" ${to ? '' : 'disabled'} aria-label="${t(label)}">${sign}</button>`;
    return `<div class="bar"><h1>${esc(text)}</h1>${extra}${b(prev, 'prev', '‹')}${b(next, 'next', '›')}</div>`;
  }

  function viewWeek(k) {
    const week = weekOf(k);
    const all = week.flatMap((w) => dayData(w).tasks);
    const now = today();
    const prev = shift(week[0], -7);
    const next = shift(week[0], 7);
    const head = navBar(`${shortDate(week[0])} – ${shortDate(week[6])}`, inRange(shift(prev, 6)) && `week/${prev}`, inRange(next) && `week/${next}`) +
      `<p class="hint lead">${t('weekSum', { a: all.filter((x) => x.done).length, b: all.length, f: week.reduce((a, w) => a + dayData(w).focus, 0) })}</p>`;
    const pill = (x) => `<button class="ev${x.done ? ' done' : ''}" draggable="${wide.matches}" data-drag="${esc(x.id)}" data-act="editTask" data-id="${esc(x.id)}">${x.time ? `<small>${x.time}</small> ` : ''}${esc(x.t)}</button>`;

    if (!wide.matches) {
      return `${head}<div class="wlist">${week.filter(inRange).map((w) => {
        const tasks = byTime(dayData(w).tasks).map(pill).join('');
        return `<section class="panel${w === now ? ' cur' : ''}"><div class="ptitle"><h2><a href="#day/${w}">${esc(cap(fmtDate(w, { weekday: 'long', day: 'numeric' })))}</a></h2>${ico('newTask', `${w}|`, t('newTaskT'), '+')}</div>${tasks ? `<div class="evs">${tasks}</div>` : `<p class="empty">${t('nothing')}</p>`}</section>`;
      }).join('')}</div>`;
    }

    const timed = all.filter((x) => x.time);
    const from = Math.min(8, ...timed.map((x) => Number(x.time.slice(0, 2))));
    const hours = Array.from({ length: 24 - from }, (_, i) => from + i);
    const cols = week.map((w) => {
      const ends = []; // end minute of the last event in each lane
      const list = byTime(dayData(w).tasks.filter((x) => x.time)).map((x) => {
        const s = toMin(x.time);
        let lane = ends.findIndex((e) => e <= s);
        if (lane < 0) lane = ends.length;
        ends[lane] = s + x.dur;
        return { x, s, lane };
      });
      const evs = list.map(({ x, s, lane }) => {
        const top = ((s - from * 60) / 60) * HOUR;
        const height = Math.max(24, (Math.min(x.dur, 1440 - s) / 60) * HOUR - 3);
        return pill(x).replace('class="ev', `style="top:${top}px;height:${height}px;left:${(lane / ends.length) * 100}%;width:calc(${100 / ends.length}% - 4px)" class="ev`);
      }).join('');
      return `<div class="col${w === now ? ' cur' : ''}${inRange(w) ? '' : ' off'}" data-slot="${w}" data-from="${from}">${evs}</div>`;
    }).join('');
    return `${head}<div class="panel weekgrid">
      <div class="wrow"><span></span>${week.map((w) => `<a class="wday${w === now ? ' cur' : ''}" href="#day/${w}"><span>${esc(fmtDate(w, { weekday: 'short' }))}</span><b>${Number(w.slice(8))}</b></a>`).join('')}</div>
      <div class="wrow aday"><span class="hr">${t('allDay')}</span>${week.map((w) => `<div class="${inRange(w) ? '' : 'off'}" data-slot="${w}">${dayData(w).tasks.filter((x) => !x.time).map(pill).join('')}</div>`).join('')}</div>
      <div class="wrow hours" style="--h:${HOUR}px;height:${hours.length * HOUR}px"><div>${hours.map((h) => `<span class="hr">${pad(h)}:00</span>`).join('')}</div>${cols}</div></div>
      <p class="hint lead">${t('weekTip')}</p>`;
  }

  /* ---------- goals ---------- */

  function goalHint(g, { have, need }) {
    const d = longDate(g.due);
    if (need && have >= need) return t('reached');
    if (g.type !== 'money' || !need) return t('until', { d });
    const now = iso(new Date());
    const from = parseIso(now < `${YEAR}-01-01` ? `${YEAR}-01-01` : now);
    const end = parseIso(g.due);
    if (end < from) return t('until', { d });
    const months = (end.getFullYear() - from.getFullYear()) * 12 + end.getMonth() - from.getMonth() + 1;
    return t('perMonth', { d, x: val(Math.ceil((need - have) / months), g) });
  }

  function viewGoals() {
    const list = state.goals.map((g, gi) => {
      const p = progress(g);
      const isMoney = g.type === 'money';
      let track = '';
      if (g.type !== 'steps') {
        const note = t(isMoney ? 'noteMoney' : g.seed === 'orders' ? 'oName' : 'noteOther');
        const entries = g.entries.slice().reverse().map((e) => `<li><span class="two-line"><b>${e.v > 0 ? '+' : ''}${esc(val(e.v, g))}</b><span>${esc(e.note ? `${e.note}, ${shortDate(e.date)}` : shortDate(e.date))}</span></span>${delBtn('delEntry', e.id, g.id)}</li>`).join('');
        track = `<form class="inline" data-form="entry" data-id="${esc(g.id)}">${isMoney ? `<input class="field amount" id="amt${esc(g.id)}" name="v" inputmode="decimal" autocomplete="off" placeholder="${t('amount')}, ${esc(g.unit)}" aria-label="${t('amount')}">` : ''}<input class="field" id="nt${esc(g.id)}" name="t" maxlength="200" autocomplete="off" placeholder="${note}" aria-label="${note}"><button class="btn soft">${isMoney ? t('add') : '+1'}</button></form>
          ${entries ? `<details data-keep="h${esc(g.id)}"${open.has(`h${g.id}`) ? ' open' : ''}><summary>${t('history', { n: g.entries.length })}</summary><ul class="rows">${entries}</ul></details>` : ''}`;
      }
      const steps = g.steps.map((s) => `<li>${check('step', `${g.id}|${s.id}`, s.done, s.t)}${delBtn('delStep', s.id, g.id)}</li>`).join('');
      const unset = !p.need && g.type !== 'steps';
      return `<article class="panel goal c-${['cobalt', 'pink', 'sun', 'sky', 'green'][gi % 5]}"><div class="gtop">${ring(`g${g.id}`, p.pct, `<span class="big">${unset ? esc(num(p.have)) : `${p.pct}%`}</span>`)}
        <div><h2>${esc(goalTitle(g))}</h2>${p.need ? `<p class="sum">${esc(t('of', { a: val(p.have, g), b: val(p.need, g) }))}</p>` : ''}<p class="hint">${esc(goalHint(g, p))}</p>
        <div class="acts">${unset ? `<button class="btn" data-act="editGoal" data-id="${esc(g.id)}">${t(isMoney ? 'setMoney' : 'setCount')}</button>` : `<button class="btn bare" data-act="editGoal" data-id="${esc(g.id)}">${t('edit')}</button>`}<button class="btn bare" data-act="delGoal" data-id="${esc(g.id)}">${t('del')}</button></div></div></div>
        ${track}<h3>${t('steps')}</h3>${steps ? `<ul class="rows">${steps}</ul>` : g.seed ? `<button class="btn soft ready" data-act="readySteps" data-id="${esc(g.id)}">${t('readySteps')}</button>` : ''}${adder('step', 'newStep', g.id)}</article>`;
    }).join('');
    return `<div class="bar"><h1>${t('goals')}</h1><button class="btn" data-act="newGoal">${t('newGoal')}</button></div>${list ? `<div class="goals">${list}</div>` : `<p class="empty">${t('noGoals')}</p>`}`;
  }

  /* ---------- orders ---------- */

  function viewOrders() {
    const unit = { type: 'money', unit: orderUnit() };
    const total = (...st) => val(round2(state.orders.filter((o) => st.includes(o.status)).reduce((a, o) => a + o.sum, 0)), unit);
    const cols = STAGES.map((s, i) => {
      const list = state.orders.filter((o) => o.status === s);
      const cards = list.map((o) => `<li class="ocard"><button class="obody" data-act="editOrder" data-id="${esc(o.id)}"><b>${esc(o.t)}</b>${o.sum ? `<span class="osum">${esc(val(o.sum, unit))}</span>` : ''}${o.contact ? `<span>${esc(o.contact)}</span>` : ''}${o.due && s !== 'paid' ? `<span>${t('until', { d: shortDate(o.due) })}</span>` : ''}</button>${i < 3 ? `<button class="btn soft" data-act="nextStage" data-id="${esc(o.id)}">${t(STAGE_NAME[STAGES[i + 1]])} ${svg('right')}</button>` : ''}</li>`).join('');
      return `<section class="panel c-${['white', 'sun', 'sky', 'green'][i]}"><div class="ptitle"><h2>${t(STAGE_NAME[s])}</h2><span class="meta">${list.length}</span></div>${cards ? `<ul class="ocards">${cards}</ul>` : `<p class="empty">${t('nothing')}</p>`}</section>`;
    }).join('');
    return `<div class="bar"><h1>${t('orders')}</h1><button class="btn" data-act="newOrder">${t('newOrder')}</button></div>
      <div class="totals"><p><span>${t('earned')}</span><b>${esc(total('paid'))}</b></p><p><span>${t('expected')}</span><b>${esc(total('talk', 'work'))}</b></p></div>
      ${state.orders.length ? '' : `<p class="empty lead">${t('noOrders')}</p>`}<div class="stages">${cols}</div>`;
  }

  /* ---------- year and month ---------- */

  function viewYear() {
    const now = iso(new Date());
    const months = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      const dots = Array.from({ length: daysIn(m) }, (_, j) => {
        const k = key(m, j + 1);
        return `<a class="dot l${level(k)}${k === now ? ' now' : ''}" href="#day/${k}" aria-label="${esc(longDate(k))}"${j ? '' : ` style="grid-column-start:${weekday(k) + 1}"`}>${j + 1}</a>`;
      }).join('');
      return `<section class="panel mini"><h2><a href="#month/${m}">${esc(monthName(m))}</a></h2><div class="dots">${dots}</div></section>`;
    }).join('');
    return `<div class="bar"><h1>${YEAR}</h1><span class="pill">${yearLine()}</span></div><div class="yeargrid">${months}</div>
      <ul class="legend"><li><i class="l1"></i>${t('lgPlan')}</li><li><i class="l2"></i>${t('lgPart')}</li><li><i class="l3"></i>${t('lgDone')}</li></ul>`;
  }

  function viewMonth(m) {
    const now = iso(new Date());
    const wds = weekOf(key(m, 1)).map((w) => `<div class="wd">${esc(fmtDate(w, { weekday: 'short' }))}</div>`).join('');
    const cells = Array.from({ length: daysIn(m) }, (_, j) => {
      const k = key(m, j + 1);
      const tasks = byTime(dayData(k).tasks);
      const list = tasks.slice(0, 2).map((x) => `<em class="${x.done ? 'done' : ''}">${esc(x.t)}</em>`).join('');
      const more = tasks.length > 2 ? `<em class="more">+${tasks.length - 2}</em>` : '';
      const n = tasks.length ? `<em class="num">${tasks.filter((x) => x.done).length}/${tasks.length}</em>` : '';
      return `<a class="cell" href="#day/${k}" aria-label="${esc(longDate(k))}"${j ? '' : ` style="grid-column-start:${weekday(k) + 1}"`}><b class="l${level(k)}${k === now ? ' now' : ''}">${j + 1}</b>${list}${more}${n}</a>`;
    }).join('');
    return navBar(monthName(m), m > 1 && `month/${m - 1}`, m < 12 && `month/${m + 1}`, `<a class="btn bare" href="#year">${t('monthBack')}</a>`) + `<div class="panel cal">${wds}${cells}</div>`;
  }

  /* ---------- balance wheel ---------- */

  const areaName = (a) => tr(window.PLANNER_AREAS[a][0]);
  const W = { c: 220, in: 46, out: 158 };
  function sector(i, r1, r2) {
    const n = AREAS.length;
    const gap = 0.018;
    const a1 = (i / n) * 2 * Math.PI - Math.PI / 2 + gap;
    const a2 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2 - gap;
    const p = (r, a) => `${(W.c + r * Math.cos(a)).toFixed(1)} ${(W.c + r * Math.sin(a)).toFixed(1)}`;
    return `M${p(r1, a1)} L${p(r2, a1)} A${r2} ${r2} 0 0 1 ${p(r2, a2)} L${p(r1, a2)} A${r1} ${r1} 0 0 0 ${p(r1, a1)}Z`;
  }
  function viewBalance() {
    const rated = AREAS.filter((a) => state.wheel[a]);
    const score = Math.round((AREAS.reduce((s, a) => s + (state.wheel[a] || 0), 0) / AREAS.length) * 10);
    const slices = AREAS.map((a, i) => {
      const v = state.wheel[a] || 0;
      const mid = ((i + 0.5) / AREAS.length) * 2 * Math.PI - Math.PI / 2;
      const x = W.c + 182 * Math.cos(mid);
      const y = W.c + 182 * Math.sin(mid);
      const r = W.in + ((W.out - W.in) * v) / 10;
      const anchor = Math.abs(Math.cos(mid)) < 0.5 ? 'middle' : Math.cos(mid) > 0 ? 'start' : 'end';
      const lx = anchor === 'middle' ? x : W.c + 166 * Math.cos(mid);
      return `<path class="slot" d="${sector(i, W.in, W.out)}"/>${v ? `<path class="fill" d="${sector(i, W.in, r)}"/><text class="sv" x="${(W.c + (r - 14) * Math.cos(mid)).toFixed(1)}" y="${(W.c + (r - 14) * Math.sin(mid) + 5).toFixed(1)}" text-anchor="middle">${v}</text>` : ''}<text class="sl" x="${lx.toFixed(1)}" y="${(y + 5).toFixed(1)}" text-anchor="${anchor}">${esc(areaName(a))}</text>`;
    }).join('');
    const rows = AREAS.map((a) => `<li><label for="w-${a}">${esc(areaName(a))}</label>${slider(`w-${a}`, { min: 0, max: 10, value: state.wheel[a] || 0, name: areaName(a), extra: `data-area="${a}"` })}<b>${state.wheel[a] || '–'}</b></li>`).join('');
    let tip = `<p class="hint">${t('rateAll')}</p>`;
    if (rated.length === AREAS.length) {
      const low = AREAS.reduce((m, a) => (state.wheel[a] < state.wheel[m] ? a : m));
      const step = tr(window.PLANNER_AREAS[low][1]);
      const on = dayData(today()).tasks.some((x) => x.t === step);
      tip = `<p class="hint">${t('weakest')}</p><p class="weak">${esc(areaName(low))}</p><p>${t('smallStep')} ${esc(step)}</p><button class="btn" data-act="planTip" data-id="${low}" ${on ? 'disabled' : ''}>${t(on ? 'inPlan' : 'toPlan')}</button>`;
    }
    return `<div class="bar"><h1>${t('wheelT')}</h1></div><div class="cols"><section class="panel wheelp"><p class="hint">${t('wheelP')}</p>
      <svg class="wheel" id="wheel" viewBox="-70 10 580 420" role="img" aria-label="${t('wheelT')}">${slices}<text class="ws" x="${W.c}" y="${W.c + 8}" text-anchor="middle">${score}</text><text class="wl" x="${W.c}" y="${W.c + 25}" text-anchor="middle">${t('score')}</text></svg></section>
      <div><section class="panel">${tip}</section><section class="panel"><ul class="ranges">${rows}</ul></section></div></div>`;
  }

  /* ---------- routing and render ---------- */

  let curDay = today();
  let curWeek = curDay;
  let curMonth = 1;
  const open = new Set(); // expanded <details>
  function route() {
    const [view, arg] = location.hash.slice(1).split('/');
    if (view === 'day' && inRange(arg)) { curDay = arg; return { tab: 'today', html: () => viewToday(curDay) }; }
    if (view === 'week') { if (isDate(arg) && weekOf(arg).some(inRange)) curWeek = arg; else if (!arg) curWeek = today(); return { tab: 'week', html: () => viewWeek(curWeek) }; }
    if (view === 'month') { const m = Number(arg); if (Number.isInteger(m) && m >= 1 && m <= 12) curMonth = m; return { tab: 'year', html: () => viewMonth(curMonth) }; }
    if (view === 'goals') return { tab: view, html: viewGoals };
    if (view === 'orders') return { tab: view, html: viewOrders };
    if (view === 'year') return { tab: view, html: viewYear };
    if (view === 'balance') return { tab: view, html: viewBalance };
    curDay = today();
    return { tab: 'today', html: () => viewToday(curDay) };
  }

  const focusKey = (el) => el && (el.id || (el.dataset && el.dataset.act && `${el.dataset.act}|${el.dataset.id}`));
  // The page title fills the width. Very long ones keep a readable size and wrap.
  function fitTitle() {
    const h = $('#view h1');
    if (!h) return;
    h.style.cssText = 'font-size:100px;white-space:nowrap;width:max-content;max-width:none;flex:none';
    const cs = getComputedStyle(h);
    const room = h.parentElement.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const size = Math.min(230, (100 * room) / (h.offsetWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)));
    h.style.cssText = `font-size:${Math.max(size * 0.995, 38)}px;${size < 38 ? '' : 'white-space:nowrap'}`;
  }
  window.addEventListener('resize', fitTitle);
  document.fonts?.addEventListener('loadingdone', fitTitle);
  function render() {
    const r = route();
    const held = focusKey(document.activeElement);
    document.documentElement.lang = state.lang;
    document.title = t('app');
    $('#nav').innerHTML = VIEWS.map((v) => `<a href="#${v}"${v === r.tab ? ' aria-current="page"' : ''}>${t(v)}</a>`).join('');
    $('#setBtn').textContent = t('settings');
    $('#view').innerHTML = r.html();
    fitTitle();
    const band = `${t('app')} / ${yearLine() || YEAR} / `.repeat(4);
    if ($('#band').textContent !== band) $('#band').textContent = band;
    if (held && !dlg.open) {
      const el = document.getElementById(held) || $$('[data-act]').find((x) => focusKey(x) === held);
      if (el) el.focus({ preventScroll: true });
    }
    requestAnimationFrame(() => requestAnimationFrame(() => $$('[data-ring]').forEach((el) => {
      el.style.setProperty('--p', el.dataset.to);
      shown[el.dataset.ring] = el.dataset.to;
    })));
  }
  const commit = () => { save(); render(); };

  /* ---------- feedback: toast, confetti ---------- */

  let toastTimer;
  function toast(msg, before) {
    undoState = before || null;
    $('#toast').innerHTML = `<span>${esc(msg)}</span>${before ? `<button data-act="undo">${t('undo')}</button>` : ''}`;
    $('#toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, before ? 7000 : 4500);
  }
  function hideToast() { $('#toast').classList.remove('on'); undoState = null; }
  function undoable(msg, fn) {
    const before = JSON.stringify(state);
    fn();
    commit();
    toast(msg, before);
  }

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function confetti(x, y, n) {
    if (calm.matches) return;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.style.cssText = `left:${x}px;top:${y}px;background:${['#ff5a36', '#ffd43d', '#1f46e0', '#3dbe6e'][i % 4]}`;
      $('#fx').append(p);
      const a = Math.random() * 2 * Math.PI;
      const r = 40 + Math.random() * (n > 20 ? 260 : 70);
      const dx = Math.cos(a) * r;
      const dy = Math.sin(a) * r - 40;
      p.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${dx}px,${dy}px) rotate(220deg)`, opacity: 1, offset: 0.5 }, { transform: `translate(${dx * 1.15}px,${dy + 110}px) rotate(420deg)`, opacity: 0 }],
        { duration: 800 + Math.random() * 600, easing: 'cubic-bezier(.16,.8,.4,1)' }).onfinish = () => p.remove();
    }
  }
  function celebrate() {
    confetti(innerWidth / 2, innerHeight / 2, 60);
    const el = document.createElement('div');
    el.className = 'bravo';
    el.innerHTML = `<b>${t('allDone')}</b><span>${t('allDoneP')}</span>`;
    $('#fx').append(el);
    setTimeout(() => el.remove(), 2200);
  }

  /* ---------- focus timer ---------- */

  let audio;
  function beep() {
    if (!audio) return;
    [0, 0.25, 0.5].forEach((d) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = 660;
      g.gain.setValueAtTime(0.12, audio.currentTime + d);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + d + 0.2);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + d);
      o.stop(audio.currentTime + d + 0.2);
    });
  }
  function tick() {
    if (!state.timer) return;
    if (Date.now() >= state.timer.end) {
      const { mins, day } = state.timer;
      state.timer = null;
      editDay(day, (d) => { d.focus += mins; });
      commit();
      beep();
      toast(t('focusEnd', { n: mins }));
      return;
    }
    const clock = $('#clock');
    if (!clock) return;
    clock.textContent = clockText();
    const arc = $('[data-ring="focus"]');
    arc.dataset.to = timerPct().toFixed(1);
    arc.style.setProperty('--p', arc.dataset.to);
  }

  /* ---------- dialogs ---------- */

  const dlg = $('#dlg');
  function show(html, focusSel, big) {
    dlg.className = big ? 'roomy' : '';
    dlg.innerHTML = html;
    if (!dlg.open) dlg.showModal();
    const el = focusSel && dlg.querySelector(focusSel);
    if (el) el.focus();
  }
  const cancelBtn = () => `<button type="button" class="btn bare" data-act="closeDlg">${t('cancel')}</button>`;
  const label = (k, input) => `<label>${t(k)}${input}</label>`;
  const text = (name, value, extra = '') => `<input class="field" name="${name}" maxlength="200" autocomplete="off" value="${esc(value)}" ${extra}>`;

  function taskDialog(task, k, time = '') {
    const x = task || { id: '', t: '', time, dur: 60 };
    show(`<form data-form="taskEdit" data-id="${esc(x.id)}"><h2>${t(task ? 'task' : 'newTaskT')}</h2>${label('goalName', text('t', x.t, 'required'))}
      ${label('date', `<input class="field" type="date" name="date" required min="${FIRST}" max="${LAST}" value="${k}">`)}
      ${timeSet('tkTime', x.time, 'time')}
      <div class="tset"><label for="tkDur">${t('dur')}</label><b id="durOut">${fmtDur(x.dur)}</b>${slider('tkDur', { min: 0, max: DURATIONS.length - 1, value: DURATIONS.indexOf(x.dur), name: t('dur'), says: fmtDur(x.dur), extra: 'name="dur"' })}</div>
      <div class="acts"><button class="btn">${t(task ? 'save' : 'add')}</button>${task ? `<button type="button" class="btn soft" data-act="delTask" data-id="${esc(x.id)}">${t('del')}</button>` : ''}${cancelBtn()}</div></form>`, task ? '' : '[name=t]');
  }
  function goalDialog(g) {
    const type = g ? g.type : 'money';
    show(`<form data-form="goal" data-id="${g ? esc(g.id) : ''}" data-type="${type}"><h2>${t(g ? 'kGoal' : 'newGoal')}</h2>
      ${label('goalName', text('title', g ? goalTitle(g) : '', 'required'))}
      ${g ? '' : label('goalType', `<select class="field" name="type" id="goalType">${options(['money', 'count', 'steps'], type, (v) => t({ money: 'tMoney', count: 'tCount', steps: 'tSteps' }[v]))}</select>`)}
      <div id="targetBox">${targetFields(type, g)}</div>
      ${label('due', `<input class="field" type="date" name="due" min="${FIRST}" max="${LAST}" required value="${g ? esc(g.due) : LAST}">`)}
      <div class="acts"><button class="btn">${t('save')}</button>${cancelBtn()}</div></form>`, g && !g.target && g.type !== 'steps' ? '[name=target]' : '[name=title]');
  }
  function targetFields(type, g) {
    if (type === 'steps') return '';
    const input = `<input class="field" name="target" inputmode="decimal" autocomplete="off" value="${g && g.target ? g.target : ''}" aria-label="${t(type === 'money' ? 'tgMoney' : 'tgCount')}">`;
    if (type === 'count') return label('tgCount', input);
    return label('tgMoney', `<span class="sumrow">${input}<select class="field" name="unit" aria-label="${t('tMoney')}">${options(CURRENCIES, g ? g.unit : orderUnit())}</select></span>`);
  }
  function orderDialog(o) {
    const x = o || { id: '', t: '', contact: '', sum: 0, due: '', status: 'lead' };
    show(`<form data-form="order" data-id="${esc(x.id)}"><h2>${t(o ? 'order' : 'newOrder')}</h2>${label('oName', text('t', x.t, 'required'))}${label('oContact', text('contact', x.contact))}
      <div class="pair"><label>${t('amount')}, ${esc(orderUnit())}<input class="field" name="target" inputmode="decimal" autocomplete="off" value="${x.sum || ''}"></label>${label('due', `<input class="field" type="date" name="due" value="${x.due}">`)}</div>
      ${label('oStatus', `<select class="field" name="status">${options(STAGES, x.status, (s) => t(STAGE_NAME[s]))}</select>`)}
      <div class="acts"><button class="btn">${t(o ? 'save' : 'add')}</button>${o ? `<button type="button" class="btn soft" data-act="delOrder" data-id="${esc(x.id)}">${t('del')}</button>` : ''}${cancelBtn()}</div></form>`, o ? '' : '[name=t]');
  }
  function payDialog(o) {
    const mg = moneyGoal();
    const og = orderGoal();
    const share = mg && o.sum;
    show(`<form data-form="pay" data-id="${esc(o.id)}"><h2>${t('payT')}</h2><p class="sum">${esc(o.t)}${o.sum ? `, ${esc(val(o.sum, { type: 'money', unit: orderUnit() }))}` : ''}</p>
      ${og ? `<p>${esc(t('payCount', { g: goalTitle(og) }))}</p>` : ''}
      ${share ? `<label>${esc(t('payP', { g: goalTitle(mg) }))}${slider('share', { min: 0, max: 100, step: 5, value: 50, name: t('payShare'), extra: `name="share" data-sum="${o.sum}" data-unit="${esc(mg.unit)}"` })}</label><p class="sum">${t('payShare')}: <b id="shareOut">${esc(val(round2(o.sum / 2), mg))}</b></p>` : ''}
      <div class="acts"><button class="btn">${t('payOk')}</button>${cancelBtn()}</div></form>`);
  }
  // Chrome offers its own install prompt; iPhone needs the Share menu
  let installEvent = null;
  const standalone = () => navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
  /* ---------- account ---------- */

  const syncText = () => t({ ok: 'syOk', wait: 'syWait', login: 'syLogin', denied: 'syDenied', error: 'syError' }[cloud.status()]);
  function accountBox() {
    if (!cloud.enabled) return '';
    if (!cloud.login()) return `<h3>${t('account')}</h3><p>${t('accP')}</p><div class="acts"><button class="btn" data-act="signIn">${t('signIn')}</button><button class="btn soft" data-act="signUp">${t('signUp')}</button></div>`;
    return `<h3>${t('account')}</h3><p class="sum mail">${esc(cloud.login())}</p><p id="syncState" role="status">${syncText()}</p><div class="acts">${cloud.status() === 'login' ? `<button class="btn" data-act="signIn">${t('signIn')}</button>` : ''}<button class="btn soft" data-act="signOut">${t('signOut')}</button><button class="btn bare" data-act="askRemove">${t('accDel')}</button></div>`;
  }
  function signDialog(create, login = '') {
    show(`<form data-form="sign" data-type="${create ? 'up' : 'in'}"><h2>${t(create ? 'signUp' : 'signIn')}</h2>
      ${label('login', `<input class="field" name="login" required autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="200" value="${esc(login)}">`)}
      ${create ? `<p>${t('loginP')}</p>` : ''}
      ${label('pass', `<input class="field" type="password" name="pass" required ${create ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'} maxlength="200">`)}
      ${create ? `<p>${t('passP')}</p>` : ''}<p class="err" id="signErr" role="alert"></p>
      <div class="acts"><button class="btn">${t(create ? 'signUp' : 'signIn')}</button>${create ? '' : `<button type="button" class="btn bare" data-act="forgot">${t('forgot')}</button>`}${cancelBtn()}</div>
      <button type="button" class="swap" data-act="${create ? 'signIn' : 'signUp'}">${t(create ? 'haveAcc' : 'noAcc')}</button></form>`, login ? '[name=pass]' : '[name=login]');
  }
  const authError = (e) => t({
    CLOSED: 'eClosed', BAD_LOGIN: 'eLogin', NO_MAIL: 'eNoMail', EMAIL_EXISTS: 'eExists', NETWORK: 'eNet', WEAK_PASSWORD: 'passP', INVALID_EMAIL: 'eLogin', TOO_MANY_ATTEMPTS_TRY_LATER: 'eMany',
    INVALID_LOGIN_CREDENTIALS: 'ePass', INVALID_PASSWORD: 'ePass', EMAIL_NOT_FOUND: 'ePass'
  }[e.code] || 'eOther');
  function rejectPassword(form) {
    const { pass } = form.elements;
    if (!pass) return;
    passFx.scatter(pass);
    pass.focus({ preventScroll: true });
  }
  // A password that is too short gets the same answer as a wrong one
  dlg.addEventListener('invalid', (e) => {
    const { target } = e;
    if (target.name !== 'pass' || !target.validity.tooShort || !target.form.elements.login.validity.valid) return;
    e.preventDefault();
    target.form.querySelector('.err').textContent = t('passP');
    rejectPassword(target.form);
  }, true);
  // Runs a request from a dialog form: locks its buttons and shows the reason when it fails
  async function attempt(form, fn) {
    const buttons = [...form.querySelectorAll('button')];
    const err = form.querySelector('.err');
    err.textContent = '';
    buttons.forEach((b) => { b.disabled = true; });
    try { await fn(); } catch (e) {
      if (!e.code) console.error(e);
      err.textContent = authError(e);
      if (['ePass', 'passP'].some((k) => err.textContent === t(k))) rejectPassword(form);
    }
    buttons.forEach((b) => { b.disabled = false; });
  }
  // Entries made on this device without an account, or null when there is nothing worth moving
  function guestState() {
    let g = null;
    try { g = normalise(JSON.parse(localStorage.getItem(cloud.guestKey))); } catch { /* nothing saved */ }
    const used = g && (Object.keys(g.days).length || g.habits.length || g.orders.length || Object.keys(g.wheel).length ||
      g.goals.some((x) => !x.seed || x.title || x.target || x.entries.length || x.steps.length));
    return used ? g : null;
  }

  // First screen for someone who has not signed in on this device
  const SKIP = `${cloud.guestKey}:skip`;
  function welcome() {
    if (!cloud.enabled || cloud.login() || localStorage.getItem(SKIP)) return;
    show(`<div class="welcome"><span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span><h2>${t('app')}</h2><p>${t('accP')}</p>
      <button class="btn wide" data-act="signUp">${t('signUp')}</button><button class="btn soft wide" data-act="signIn">${t('signIn')}</button>
      <button class="swap" data-act="skip">${t('skip')}</button></div>`);
  }

  function settingsDialog() {
    show(`<h2>${t('settings')}</h2>${accountBox()}<div class="pair">${label('yourName', `<input class="field" id="name" maxlength="40" autocomplete="off" value="${esc(state.name)}">`)}
      ${label('language', `<select class="field" id="lang">${options(LANGS, state.lang, (l) => ({ uk: 'Українська', ru: 'Русский', en: 'English' }[l]))}</select>`)}</div>
      <div class="sound">${label('clicks', `<select class="field" id="clicks">${options(window.plannerClick.kinds, window.plannerClick.kind(), (k) => t(`snd_${k}`))}</select>`)}</div>
      ${standalone() ? '' : `<h3>${t('instT')}</h3>${installEvent ? `<div class="acts"><button class="btn soft" data-act="install">${t('instB')}</button></div>` : `<p>${t('instP')}</p>`}`}
      <h3>${t('icsT')}</h3><p>${t('icsP')}</p><div class="acts"><button class="btn soft" data-act="ics">${t('icsB')}</button></div>
      <h3>${t('backupT')}</h3><p>${t(cloud.login() ? 'backupC' : 'backupP')}</p><div class="acts"><button class="btn soft" data-act="export">${t('exportB')}</button><button class="btn soft" data-act="import">${t('importB')}</button></div>
      <div class="acts end"><button class="btn" data-act="closeDlg">${t('close')}</button></div>`);
  }

  // Brain dump: write, check, add
  let draft = '';
  let sorted = [];
  function dumpDialog() {
    show(`<form data-form="dump"><div class="ptitle"><h2>${t('dumpT')}</h2></div><textarea class="field" name="text" id="dumpText" aria-label="${t('dumpT')}" placeholder="${esc(t('dumpHint'))}">${esc(draft)}</textarea><p>${t('dumpRule')}</p><div class="acts"><button class="btn">${t('dumpGo')}</button>${cancelBtn()}</div></form>`, '#dumpText');
  }
  function reviewDialog() {
    const now = today();
    const tom = shift(now, 1);
    const groups = [['today', (x) => x.kind === 'task' && x.date === now], ['upcoming', (x) => x.kind === 'task' && x.date !== now], ['habits', (x) => x.kind === 'habit'], ['goals', (x) => x.kind === 'goal']];
    const cols = groups.map(([name, test]) => {
      const rows = sorted.map((x, i) => ({ x, i })).filter(({ x }) => test(x)).sort((a, b) => (a.x.date || '').localeCompare(b.x.date || '')).map(({ x, i }) => {
        const dates = [...new Set([now, ...(tom <= LAST ? [tom] : []), ...(x.date ? [x.date] : [])])];
        const opts = [...dates, 'habit', 'goal'];
        const name2 = (v) => (v === now ? t('today') : v === tom ? t('tomorrowW') : v === 'habit' ? t('kHabit') : v === 'goal' ? t('kGoal') : cap(fmtDate(v, { weekday: 'short', day: 'numeric', month: 'short' })));
        return `<li><span class="two-line"><b>${esc(x.t)}</b>${x.kind === 'task' && x.time ? `<span>${x.time}</span>` : ''}</span><select class="mini-sel" data-sorted="${i}" aria-label="${esc(x.t)}">${options(opts, x.kind === 'task' ? x.date : x.kind, name2)}</select>${ico('dropSorted', i, t('del'), '×')}</li>`;
      }).join('');
      return `<section><div class="ptitle"><h3>${t(name)}</h3></div>${rows ? `<ul class="rows">${rows}</ul>` : `<p class="empty">${t('nothing')}</p>`}</section>`;
    }).join('');
    show(`<h2>${t('dumpCheck')}</h2><div class="sorted">${cols}</div><div class="acts"><button class="btn" data-act="addSorted" ${sorted.length ? '' : 'disabled'}>${t('dumpAdd', { n: sorted.length })}</button><button class="btn soft" data-act="dump">${t('dumpEdit')}</button>${cancelBtn()}</div>`, '', true);
  }

  /* ---------- files ---------- */

  function download(name, type, body) {
    const url = URL.createObjectURL(new Blob([body], { type }));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function icsFile() {
    const text2 = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
    const fold = (s) => { const c = Array.from(s); const out = []; while (c.length) out.push(c.splice(0, 30).join('')); return out.join('\r\n '); };
    const stamp = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
    const events = Object.keys(state.days).filter((k) => k >= iso(new Date())).sort().flatMap((k) => state.days[k].tasks.filter((x) => x.time && !x.done).map((x) => [
      'BEGIN:VEVENT', `UID:${x.id}@planner-2027`, `DTSTAMP:${stamp}`, `DTSTART:${k.replace(/-/g, '')}T${x.time.replace(':', '')}00`, `DURATION:PT${x.dur}M`, fold(`SUMMARY:${text2(x.t)}`),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', fold(`DESCRIPTION:${text2(x.t)}`), 'END:VALARM', 'END:VEVENT'
    ]));
    return events.length ? ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Planner 2027//EN', ...events.flat(), 'END:VCALENDAR', ''].join('\r\n') : '';
  }

  /* ---------- actions ---------- */

  const findGoal = (id) => state.goals.find((g) => g.id === id);
  const findOrder = (id) => state.orders.find((o) => o.id === id);
  function without(list, id) { return list.filter((x) => x.id !== id); }
  function setStage(o, status) {
    if (o.status === 'paid' && status !== 'paid') state.goals.forEach((g) => { g.entries = g.entries.filter((e) => e.ref !== o.id); });
    o.status = status;
  }

  const actions = {
    go: (id) => { location.hash = id; },
    day: (id) => { if (inRange(id)) location.hash = id === today() ? 'today' : `day/${id}`; },
    task: (id, _, e) => {
      const { k, task } = findTask(id);
      task.done = !task.done;
      commit();
      if (!task.done) return;
      if (dayData(k).tasks.every((x) => x.done)) celebrate(); else if (e.clientX) confetti(e.clientX, e.clientY, 14);
    },
    tomorrow: (id) => undoable(t('moved'), () => placeTask(id, shift(findTask(id).k, 1))),
    pull: () => undoable(t('moved'), () => overdueTasks(today()).forEach((id) => placeTask(id, today()))),
    editTask: (id) => { const { k, task } = findTask(id); taskDialog(task, k); },
    newTask: (id) => { const [k, time] = id.split('|'); taskDialog(null, k, time); },
    delTask: (id) => { dlg.close(); undoable(t('deleted'), () => editDay(findTask(id).k, (d) => { d.tasks = without(d.tasks, id); })); },
    planStep: (id, gid) => { addTask(curDay, { t: findGoal(gid).steps.find((s) => s.id === id).t }); commit(); },
    planTip: (a) => { addTask(today(), { t: tr(window.PLANNER_AREAS[a][1]) }); commit(); },
    habit: (id) => { const [h, k] = id.split('|'); editDay(k, (d) => { d.habits = d.habits.includes(h) ? d.habits.filter((x) => x !== h) : [...d.habits, h]; }); commit(); },
    delHabit: (id) => undoable(t('deleted'), () => {
      state.habits = without(state.habits, id);
      for (const k of Object.keys(state.days)) editDay(k, (d) => { d.habits = d.habits.filter((h) => h !== id); });
    }),
    water: (n) => { editDay(curDay, (d) => { d.water = clamp(d.water + Number(n), 0, 20); }); commit(); },
    startFocus: () => {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx && !audio) audio = new Ctx();
      state.timer = { end: Date.now() + state.focusLen * 60000, mins: state.focusLen, day: curDay };
      commit();
    },
    stopFocus: () => {
      const { end, mins, day } = state.timer;
      const spent = Math.floor(mins - (end - Date.now()) / 60000);
      state.timer = null;
      if (spent > 0) editDay(day, (d) => { d.focus += spent; });
      commit();
    },
    step: (id, _, e) => {
      const [gid, sid] = id.split('|');
      const s = findGoal(gid).steps.find((x) => x.id === sid);
      s.done = !s.done;
      commit();
      if (s.done && e.clientX) confetti(e.clientX, e.clientY, 14);
    },
    readySteps: (id) => { const g = findGoal(id); g.steps.push(...window.PLANNER_STEPS[g.seed].map((s) => ({ id: uid(), t: tr(s), done: false }))); commit(); },
    delStep: (id, gid) => undoable(t('deleted'), () => { const g = findGoal(gid); g.steps = without(g.steps, id); }),
    delEntry: (id, gid) => undoable(t('deleted'), () => { const g = findGoal(gid); g.entries = without(g.entries, id); }),
    newGoal: () => goalDialog(null),
    editGoal: (id) => goalDialog(findGoal(id)),
    delGoal: (id) => undoable(t('deleted'), () => { state.goals = without(state.goals, id); }),
    newOrder: () => orderDialog(null),
    editOrder: (id) => orderDialog(findOrder(id)),
    delOrder: (id) => { dlg.close(); undoable(t('deleted'), () => { state.orders = without(state.orders, id); }); },
    nextStage: (id) => {
      const o = findOrder(id);
      const next = STAGES[STAGES.indexOf(o.status) + 1];
      if (next === 'paid') payDialog(o); else { setStage(o, next); commit(); }
    },
    dump: dumpDialog,
    dropSorted: (i) => { sorted.splice(Number(i), 1); reviewDialog(); },
    addSorted: () => {
      const n = sorted.length;
      dlg.close();
      undoable(t('added', { n }), () => {
        for (const x of sorted) {
          if (x.kind === 'task') addTask(x.date, { t: x.t, time: x.time || '' });
          else if (x.kind === 'habit') state.habits.push({ id: uid(), t: x.t });
          else state.goals.push(newGoal({ title: x.t, type: x.target ? 'money' : 'steps', target: x.target || null, unit: orderUnit(), due: x.due || LAST }));
        }
      });
      sorted = [];
      draft = '';
    },
    settings: settingsDialog,
    signIn: () => signDialog(false, cloud.login()),
    signUp: () => signDialog(true),
    skip: () => { localStorage.setItem(SKIP, '1'); dlg.close(); },
    forgot: () => {
      const form = dlg.querySelector('form');
      const { login } = form.elements;
      if (!login.reportValidity()) return;
      attempt(form, async () => {
        await cloud.reset(login.value.trim()).catch((e) => { if (e.code !== 'EMAIL_NOT_FOUND') throw e; });
        form.querySelector('.err').textContent = t('resetSent');
      });
    },
    moveGuest: async () => {
      const g = guestState();
      dlg.close();
      if (!g) return;
      state = normalise({ ...cloud.adopt(state, g), lang: state.lang });
      commit();
      await cloud.sync();
      if (!cloud.dirty()) localStorage.removeItem(cloud.guestKey); // the cloud has them now
      toast(t('guestMoved'));
    },
    signOut: async () => {
      dlg.close();
      if (await cloud.leave()) { toast(t('signedOut')); welcome(); }
      else show(`<h2>${t('outT')}</h2><p>${t('outP')}</p><div class="acts"><button class="btn" data-act="closeDlg">${t('stay')}</button><button class="btn soft" data-act="forceOut">${t('outForce')}</button></div>`);
    },
    forceOut: async () => { dlg.close(); await cloud.leave(true); toast(t('signedOut')); },
    askRemove: () => show(`<form data-form="remove"><h2>${t('accDel')}</h2><p>${t('accDelP')}</p><input autocomplete="username" value="${esc(cloud.login())}" hidden>${label('pass', '<input class="field" type="password" name="pass" required autocomplete="current-password">')}
      <p class="err" role="alert"></p><div class="acts"><button class="btn">${t('accDelB')}</button>${cancelBtn()}</div></form>`, '[name=pass]'),
    install: () => { installEvent.prompt(); installEvent = null; dlg.close(); },
    closeDlg: () => dlg.close(),
    undo: () => { if (undoState) { state = JSON.parse(undoState); hideToast(); commit(); } },
    export: () => { download('planner-2027.json', 'application/json', JSON.stringify(state, null, 2)); dlg.close(); },
    ics: () => { const f = icsFile(); dlg.close(); if (f) download('planner-2027.ics', 'text/calendar', f); else toast(t('icsNone')); },
    import: () => $('#importFile').click()
  };

  // Reads an optional positive number; shows the browser's hint when it is wrong.
  function readSum(input) {
    if (!input || !input.value.trim()) return { ok: true, n: null };
    const n = parseNum(input.value);
    if (n && n > 0) return { ok: true, n };
    input.setCustomValidity(t('badNum'));
    input.reportValidity();
    return { ok: false };
  }

  // A form handler returns true when the state changed.
  const forms = {
    task: (f) => { const s = f.t.value.trim(); if (!s) return false; addTask(curDay, window.parseTime(s)); return true; },
    habit: (f) => { const s = f.t.value.trim(); if (!s) return false; state.habits.push({ id: uid(), t: s }); return true; },
    step: (f, id) => { const s = f.t.value.trim(); if (!s) return false; findGoal(id).steps.push({ id: uid(), t: s, done: false }); return true; },
    entry: (f, id) => {
      const g = findGoal(id);
      const v = g.type === 'money' ? parseNum(f.v.value) : 1;
      if (!v) { toast(t('badNum')); f.v.focus(); return false; }
      g.entries.push({ id: uid(), v, note: f.t.value.trim(), date: iso(new Date()), ref: '' });
      return true;
    },
    taskEdit: (f, id) => {
      const name = f.t.value.trim();
      if (!name || !inRange(f.date.value)) return false;
      const data = { t: name, time: f.time.value.slice(0, 5), dur: DURATIONS[f.dur.value] };
      if (id) placeTask(id, f.date.value, data); else addTask(f.date.value, data);
      dlg.close();
      return true;
    },
    goal: (f, id, form) => {
      const name = f.title.value.trim();
      const { ok, n } = readSum(f.target);
      if (!name || !ok) return false;
      const old = findGoal(id);
      const g = old || newGoal({ type: f.type.value });
      if (!old) state.goals.push(g);
      // Keep the built-in title translatable until the user really changes it.
      g.title = g.seed && name === goalTitle({ ...g, title: '' }) ? '' : name;
      if (form.dataset.type !== 'steps' || !old) g.target = n;
      g.due = f.due.value;
      if (f.unit) g.unit = f.unit.value;
      dlg.close();
      return true;
    },
    order: (f, id) => {
      const name = f.t.value.trim();
      const { ok, n } = readSum(f.target);
      if (!name || !ok) return false;
      const old = findOrder(id);
      const o = old || { id: uid(), status: 'lead' };
      if (!old) state.orders.push(o);
      Object.assign(o, { t: name, contact: f.contact.value.trim(), sum: n || 0, due: f.due.value });
      const next = f.status.value;
      if (next === 'paid' && o.status !== 'paid') { payDialog(o); return true; }
      setStage(o, next);
      dlg.close();
      return true;
    },
    pay: (f, id) => {
      const o = findOrder(id);
      const mg = moneyGoal();
      const og = orderGoal();
      const entry = (v) => ({ id: uid(), v, note: o.t, date: iso(new Date()), ref: o.id });
      o.status = 'paid';
      if (og) og.entries.push(entry(1));
      const part = f.share ? round2((o.sum * Number(f.share.value)) / 100) : 0;
      if (mg && part) mg.entries.push(entry(part));
      dlg.close();
      confetti(innerWidth / 2, innerHeight / 2, 40);
      return true;
    },
    sign: (f, _, form) => {
      attempt(form, async () => {
        await cloud.enter(f.login.value, f.pass.value, form.dataset.type === 'up');
        await passFx.dance(form.elements.pass);
        if (guestState()) show(`<h2>${t('guestT')}</h2><p>${t('guestP')}</p><div class="acts"><button class="btn" data-act="moveGuest">${t('guestYes')}</button><button class="btn soft" data-act="closeDlg">${t('guestNo')}</button></div>`);
        else { dlg.close(); toast(t('signedIn')); }
      });
      return false;
    },
    remove: (f, _, form) => {
      attempt(form, async () => { await cloud.remove(f.pass.value); dlg.close(); toast(t('accGone')); });
      return false;
    },
    dump: (f) => {
      draft = f.text.value;
      sorted = window.parsePlan(draft, parseIso(today())).map((x) => (x.kind === 'task' && !inRange(x.date) ? { ...x, date: today() } : x));
      if (sorted.length) reviewDialog(); else f.text.focus();
      return false;
    }
  };

  /* ---------- events ---------- */

  // Time under the pointer in a week column, rounded to half an hour
  function slotTime(slot, e) {
    if (!slot.dataset.from) return '';
    const y = e.clientY - slot.getBoundingClientRect().top;
    return toTime(clamp(Number(slot.dataset.from) * 60 + Math.floor(y / HOUR * 2) * 30, 0, 1410));
  }
  document.addEventListener('click', (e) => {
    if (e.target === dlg) { dlg.close(); return; }
    const el = e.target.closest('[data-act]');
    if (el) { actions[el.dataset.act](el.dataset.id, el.dataset.goal, e); return; }
    const slot = e.target.closest('[data-slot]');
    if (slot && inRange(slot.dataset.slot)) { taskDialog(null, slot.dataset.slot, slotTime(slot, e)); return; }
    const wheel = e.target.closest('#wheel');
    if (wheel) {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(wheel.getScreenCTM().inverse());
      const r = Math.hypot(p.x - W.c, p.y - W.c);
      if (r < W.in || r > W.out + 6) return;
      const a = (Math.atan2(p.y - W.c, p.x - W.c) + Math.PI * 2.5) % (2 * Math.PI);
      state.wheel[AREAS[Math.floor((a / (2 * Math.PI)) * AREAS.length)]] = clamp(Math.ceil(((r - W.in) / (W.out - W.in)) * 10), 1, 10);
      commit();
    }
  });
  document.addEventListener('pointerdown', (e) => { sliding = e.target.type === 'range'; });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { sliding = false; });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-form]');
    if (!form) return;
    e.preventDefault();
    if (forms[form.dataset.form](form.elements, form.dataset.id, form)) commit();
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.type === 'range') slide(el);
    else if (AXES[el.id]) $(`#${el.id}S`).parentElement.outerHTML = timeSlider(el.id, el.value.slice(0, 5));
    if (el.id === 'note') { editDay(curDay, (d) => { d.note = el.value; }); save(); }
    if (el.id === 'dumpText') draft = el.value;
    if (el.name === 'target') el.setCustomValidity('');
    if (el.id === 'share') $('#shareOut').textContent = val(round2((el.dataset.sum * el.value) / 100), { type: 'money', unit: el.dataset.unit });
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'water') { editDay(curDay, (d) => { d.water = Number(el.value); }); commit(); }
    if (el.id === 'focusLen') { state.focusLen = Number(el.value); commit(); }
    if (el.id === 'clicks') window.plannerClick.choose(el.value);
    if (el.id === 'lang') { state.lang = el.value; commit(); settingsDialog(); }
    if (el.id === 'name') { state.name = el.value.trim(); commit(); }
    if (el.id === 'goalType') $('#targetBox').innerHTML = targetFields(el.value, null);
    if (['slFrom', 'slTo', 'slFromS', 'slToS'].includes(el.id)) {
      const from = $('#slFrom').value.slice(0, 5);
      const to = $('#slTo').value.slice(0, 5);
      if (isTime(from) && isTime(to)) { editDay(curDay, (d) => { d.sleep = { from, to }; }); commit(); }
      else if (!from && !to) { editDay(curDay, (d) => { d.sleep = null; }); commit(); }
    }
    if (el.dataset.area) {
      if (Number(el.value)) state.wheel[el.dataset.area] = Number(el.value); else delete state.wheel[el.dataset.area];
      commit();
    }
    if (el.dataset.sorted) {
      const x = sorted[Number(el.dataset.sorted)];
      if (isDate(el.value)) Object.assign(x, { kind: 'task', date: el.value }); else x.kind = el.value;
      reviewDialog();
    }
  });
  document.addEventListener('toggle', (e) => {
    const k = e.target.dataset && e.target.dataset.keep;
    if (k) { if (e.target.open) open.add(k); else open.delete(k); }
  }, true);

  let dragged = null;
  document.addEventListener('dragstart', (e) => {
    const el = e.target.closest && e.target.closest('[data-drag]');
    if (!el) return;
    dragged = el.dataset.drag;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragged);
  });
  document.addEventListener('dragover', (e) => {
    const slot = dragged && e.target.closest('[data-slot]');
    $$('.over').forEach((x) => x !== slot && x.classList.remove('over'));
    if (slot && inRange(slot.dataset.slot)) { e.preventDefault(); slot.classList.add('over'); }
  });
  document.addEventListener('drop', (e) => {
    const slot = dragged && e.target.closest('[data-slot]');
    if (!slot || !inRange(slot.dataset.slot)) return;
    e.preventDefault();
    placeTask(dragged, slot.dataset.slot, { time: slotTime(slot, e) });
    commit();
  });
  document.addEventListener('dragend', () => { dragged = null; $$('.over').forEach((x) => x.classList.remove('over')); });

  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let next = null;
    try { next = normalise(JSON.parse(await file.text())); } catch { /* reported below */ }
    dlg.close();
    if (next) undoable(t('imported'), () => { state = next; });
    else toast(t('badFile'));
  });
  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
  window.addEventListener('storage', (e) => { if (e.key === cloud.key()) { state = load(); render(); } });
  wide.addEventListener('change', render);
  // Refresh "today" when the app is reopened on another date.
  let renderedOn = iso(new Date());
  document.addEventListener('visibilitychange', () => {
    const now = iso(new Date());
    if (document.hidden) return;
    tick();
    if (now !== renderedOn) { renderedOn = now; render(); }
  });

  render();
  tick();
  cloud.start();
  welcome();
  setInterval(tick, 1000);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode unavailable:', err));
  }
})();
