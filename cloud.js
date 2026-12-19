'use strict';
// Accounts and sync through the Firebase REST API (no SDK). Each account owns one document, planners/{uid}.
(() => {
  const cfg = window.PLANNER_CLOUD || {};
  const AUTH = cfg.authUrl || 'https://identitytoolkit.googleapis.com/v1';
  const TOKEN = cfg.tokenUrl || 'https://securetoken.googleapis.com/v1';
  const STORE = cfg.storeUrl || 'https://firestore.googleapis.com/v1';
  const KEY = 'planner-2027';
  const SESSION = `${KEY}:session`;

  /* ---------- three-way merge ---------- */

  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const canon = (x) => JSON.stringify(x, (_, v) => (isObj(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
  const same = (a, b) => canon(a) === canon(b);
  const idOf = (x) => (isObj(x) ? x.id : x);

  // b: last common version, l: this device, r: the cloud. An edit beats a deletion; on a direct clash this device wins.
  function merge(b, l, r) {
    if (same(l, r) || same(b, r)) return l;
    if (b !== undefined && same(b, l)) return r;
    const pick = (has, get) => {
      if (has(l) && has(r)) return { keep: true, v: merge(has(b) ? get(b) : undefined, get(l), get(r)) };
      const side = has(l) ? l : r;
      return has(b) && same(get(b), get(side)) ? { keep: false } : { keep: true, v: get(side) };
    };
    if (Array.isArray(l) && Array.isArray(r)) {
      const ids = [...new Set([...l, ...r].map(idOf))];
      return ids.map((id) => pick((s) => Array.isArray(s) && s.some((x) => idOf(x) === id), (s) => s.find((x) => idOf(x) === id))).filter((x) => x.keep).map((x) => x.v);
    }
    if (isObj(l) && isObj(r)) {
      const out = {};
      for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
        const x = pick((s) => isObj(s) && Object.hasOwn(s, k), (s) => s[k]);
        if (x.keep) out[k] = x.v;
      }
      return out;
    }
    return l;
  }

  // A task moved on one device and edited on the other would end up on two days: keep this device's day.
  function oneDayPerTask(state, local) {
    const home = {};
    for (const [k, d] of Object.entries(local.days)) for (const x of d.tasks) home[x.id] = k;
    const seen = new Set();
    for (const [k, d] of Object.entries(state.days)) {
      d.tasks = d.tasks.filter((x) => {
        if (seen.has(x.id) || (home[x.id] && home[x.id] !== k && state.days[home[x.id]]?.tasks.some((y) => y.id === x.id))) return false;
        seen.add(x.id);
        return true;
      });
    }
    return state;
  }

  /* ---------- requests ---------- */

  const fail = (code) => Object.assign(new Error(code), { code });
  async function request(url, options) {
    let res;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 15000);
    try {
      res = await fetch(url, { ...options, signal: stop.signal, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body;
      const err = body.error || {};
      // Firestore puts the reason in status, sign-in puts it in message ("WEAK_PASSWORD : ...")
      const auth = !url.startsWith(STORE);
      throw fail((auth ? String(err.message || '').split(' ')[0] : err.status) || `HTTP_${res.status}`);
    } catch (e) {
      throw e.code && typeof e.code === 'string' ? e : fail('NETWORK');
    } finally {
      clearTimeout(timer);
    }
  }
  const auth = (method, body) => request(`${AUTH}/accounts:${method}?key=${encodeURIComponent(cfg.apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });

  let app; // callbacks from app.js
  let session = null;
  let idToken = '';
  let expires = 0;
  let status = 'ok'; // ok, busy, wait (no network), login, denied, error

  function useToken(token, seconds) {
    idToken = token;
    expires = Date.now() + (Number(seconds) - 120) * 1000;
  }
  async function token() {
    if (idToken && Date.now() < expires) return idToken;
    const r = await request(`${TOKEN}/token?key=${encodeURIComponent(cfg.apiKey)}`, {
      method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: session.refresh })
    });
    useToken(r.id_token, r.expires_in);
    session.refresh = r.refresh_token;
    localStorage.setItem(SESSION, JSON.stringify(session));
    return idToken;
  }
  async function store(method, uid, bearer, query = '', body) {
    const url = `${STORE}/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/planners/${encodeURIComponent(uid)}${query}`;
    return request(url, { method, headers: { Authorization: `Bearer ${bearer}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  }
  async function read(uid, bearer) {
    let doc;
    try { doc = await store('GET', uid, bearer); } catch (e) {
      if (e.code === 'NOT_FOUND') return null;
      throw e;
    }
    let state = null;
    try { state = app.normalise(JSON.parse(doc.fields.data.stringValue)); } catch { /* handled below */ }
    if (!state) throw fail('BAD_DATA'); // never overwrite a document we cannot read
    return { state: shared(state), time: doc.updateTime };
  }
  const write = (uid, bearer, state, time) => store('PATCH', uid, bearer,
    time ? `?currentDocument.updateTime=${encodeURIComponent(time)}` : '?currentDocument.exists=false',
    { fields: { data: { stringValue: JSON.stringify(state) }, saved: { timestampValue: new Date().toISOString() } } });

  /* ---------- sync ---------- */

  // Language and a running timer belong to the device, not to the account.
  const shared = (s) => { const { lang, timer, ...rest } = s; return rest; };
  const dataKey = () => (session ? `${KEY}:${session.uid}` : KEY);
  const baseKey = () => `${KEY}:${session.uid}:base`;
  const getBase = () => { try { return JSON.parse(localStorage.getItem(baseKey())) || undefined; } catch { return undefined; } };
  const setBase = (s) => localStorage.setItem(baseKey(), JSON.stringify(s));
  const dirty = () => !!session && !same(getBase(), shared(app.state()));

  function setStatus(s) {
    status = s;
    app.onStatus();
  }
  const statusOf = (e) => {
    if (e.code === 'NETWORK') return 'wait';
    if (['TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'USER_DISABLED', 'USER_NOT_FOUND', 'UNAUTHENTICATED'].includes(e.code)) return 'login';
    return e.code === 'PERMISSION_DENIED' ? 'denied' : 'error';
  };

  let running = null;
  let timer;
  function schedule(ms = 2000) {
    if (!session) return;
    clearTimeout(timer);
    timer = setTimeout(sync, ms);
  }
  function sync() {
    if (!session) return Promise.resolve();
    if (!running) running = syncOnce().finally(() => { running = null; });
    return running;
  }
  async function syncOnce() {
    const mine = session;
    clearTimeout(timer);
    try {
      for (let i = 0; i < 4; i++) {
        const bearer = await token();
        const remote = await read(mine.uid, bearer);
        if (session !== mine) return;
        const local = shared(app.state());
        let merged = local;
        if (remote) {
          merged = shared(app.normalise(oneDayPerTask(structuredClone(merge(getBase(), local, remote.state)), local)));
          if (!same(merged, local)) {
            if (app.busy()) { schedule(3000); return; } // do not redraw while the user is typing
            app.replace(merged);
          }
          setBase(remote.state); // this device now contains everything from the cloud
          if (same(merged, remote.state)) break;
        }
        try {
          await write(mine.uid, bearer, merged, remote && remote.time);
          if (session !== mine) return;
          setBase(merged);
          break;
        } catch (e) {
          // Another device saved first: read again and merge
          if (!['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED'].includes(e.code) || i === 3) throw e;
        }
      }
      setStatus('ok');
      if (dirty()) schedule();
    } catch (e) {
      if (session !== mine) return;
      if (e.code === 'UNAUTHENTICATED') idToken = '';
      if (!e.code) console.error(e);
      setStatus(statusOf(e));
    }
  }

  /* ---------- account ---------- */

  // Firebase knows only emails, so a plain login becomes an address in a reserved domain that never gets mail.
  const DOMAIN = '@planner.example.com';
  const isMail = (s) => s.includes('@');
  function address(login) {
    const s = login.trim().toLowerCase();
    if (isMail(s)) return s;
    if (!/^[a-z0-9][a-z0-9_-]{2,29}$/.test(s)) throw fail('BAD_LOGIN');
    return s + DOMAIN;
  }

  async function enter(login, password, create) {
    const email = address(login);
    const r = await auth(create ? 'signUp' : 'signInWithPassword', { email, password, returnSecureToken: true });
    let remote;
    try { remote = await read(r.localId, r.idToken); } catch (e) {
      if (e.code !== 'PERMISSION_DENIED') throw e;
      if (create) await auth('delete', { idToken: r.idToken }).catch(() => {});
      throw fail('CLOSED');
    }
    session = { uid: r.localId, email: r.email, refresh: r.refreshToken };
    localStorage.setItem(SESSION, JSON.stringify(session));
    useToken(r.idToken, r.expiresIn);
    status = 'ok';
    // Entries kept from an earlier session on this device are merged by sync(), not replaced
    if (!localStorage.getItem(dataKey())) {
      if (remote) setBase(remote.state);
      app.open(remote && remote.state);
    } else app.open();
    await sync();
  }
  function forget() {
    localStorage.removeItem(dataKey());
    localStorage.removeItem(baseKey());
    localStorage.removeItem(SESSION);
    clearTimeout(timer);
    session = null;
    idToken = '';
    app.open();
  }
  // Returns false when there are entries that did not reach the cloud
  async function leave(force) {
    if (!force && dirty()) {
      await sync();
      if (dirty()) return false;
    }
    forget();
    return true;
  }
  async function remove(password) {
    const r = await auth('signInWithPassword', { email: session.email, password, returnSecureToken: true });
    await store('DELETE', r.localId, r.idToken);
    await auth('delete', { idToken: r.idToken });
    forget();
  }

  // Adds the entries made on this device before signing in
  function adopt(state, guest) {
    const g = shared(structuredClone(guest));
    const s = shared(structuredClone(state));
    for (const goal of g.goals) {
      const twin = goal.seed && s.goals.find((x) => x.seed === goal.seed);
      if (!twin) continue;
      goal.id = twin.id;
      if (!twin.target && !twin.title && !twin.entries.length && !twin.steps.length) s.goals = s.goals.filter((x) => x !== twin);
    }
    return { ...merge(undefined, s, g), name: s.name || g.name };
  }

  window.plannerCloud = {
    enabled: !!(cfg.apiKey && cfg.projectId),
    guestKey: KEY,
    init(callbacks) {
      app = callbacks;
      if (!this.enabled) return;
      try { session = JSON.parse(localStorage.getItem(SESSION)); } catch { session = null; }
      if (!session || !session.uid || !session.refresh) session = null;
    },
    start() {
      if (!this.enabled) return;
      sync();
      window.addEventListener('online', () => sync());
      document.addEventListener('visibilitychange', () => sync());
      setInterval(() => { if (!document.hidden) sync(); }, 60000);
      window.addEventListener('storage', (e) => { if (e.key === SESSION && !!e.newValue !== !!session) location.reload(); });
    },
    key: dataKey,
    login: () => (session ? session.email.replace(DOMAIN, '') : ''),
    status: () => status,
    changed: () => schedule(),
    async reset(login) {
      if (!isMail(login) || login.trim().toLowerCase().endsWith(DOMAIN)) throw fail('NO_MAIL');
      await auth('sendOobCode', { requestType: 'PASSWORD_RESET', email: address(login) });
    },
    sync, enter, leave, remove, adopt, merge, dirty
  };
})();
