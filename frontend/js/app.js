/**
 * App state and behaviour (Alpine.js component "app").
 * All checks happen on the server; here we only reflect `locked` and the server time (DIRECTIONS, Frontend).
 * `?mock` in the URL uses fake data (js/mock.js) to work on the interface without logging in.
 */
import Alpine from 'https://cdn.jsdelivr.net/npm/alpinejs@3.17.6/dist/module.esm.min.js';
import * as realApi from './api.js';

const MOCK = new URLSearchParams(location.search).has('mock');
const api = MOCK ? await import('./mock.js') : realApi;

// ?mock keeps its data under other keys, so fake data never shows up in the real app on the same device.
const KEY = MOCK ? 'psa.mock.' : 'psa.';
const CACHE_KEY = `${KEY}cache`;
const AVATAR_KEY = `${KEY}avatars`;
const MDS_KEY = `${KEY}mds`; // preloaded matchdays kept on the device
const PRELOAD = 3; // matchdays preloaded before and after the one on screen
const STALE_MS = 60000; // a preloaded matchday older than this is refreshed in the background
const AVATAR_PX = 160;
const TZ = 'Europe/Rome';
const fmtTime = new Intl.DateTimeFormat('it-IT', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const fmtKey = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }); // yyyy-mm-dd
const fmtLong = new Intl.DateTimeFormat('it-IT', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const WEEKDAYS_LONG = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const COLORS = ['#ffd24a', '#7dd3fc', '#f9a8d4', '#a7f3d0', '#fdba74', '#c4b5fd', '#fca5a5', '#bef264', '#e5e7eb', '#5eead4', '#fde68a', '#93c5fd'];
const LIVE = ['IN_PLAY', 'PAUSED'];
const QUICK = [[1, 0], [2, 1], [1, 1], [0, 0], [2, 0], [0, 1], [1, 2], [2, 2]];
const DAY_MS = 86400000;

const dayKey = (iso) => fmtKey.format(new Date(iso));
const keyToDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
const dateToKey = (date) => date.toISOString().slice(0, 10);
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const sign = (a, b) => Math.sign(a - b);

const HIST_KEY = `${KEY}history`; // the race (points per matchday), kept on the device
const HIST_STALE_MS = 60000;
const RACE_ROW = 38; // px between two rows of the race
const REPLAY_MS = 900;
const PHASES = ['Generale', 'Apertura', 'Clausura'];
let garaCache = { key: '', data: null }; // computed race data, outside Alpine's reactivity

/** SVG element built with DOM APIs (text always via textContent, never innerHTML). */
const svgEl = (tag, attrs = {}, text) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const AXIS = { 'font-size': 8.5, fill: 'rgba(255,255,255,.45)' };
const ticks = (from, to) => [...new Set([from, from + Math.round((to - from) / 3), from + Math.round((2 * (to - from)) / 3), to])];

/** exact | sign | wrong for a played match, none if not played yet, miss without prediction. */
const kindOf = (pred, m) => {
  if (!pred || pred.predHome === null || pred.predHome === undefined) return 'miss';
  if (m.homeGoals === null || m.homeGoals === undefined) return 'none';
  if (pred.predHome === m.homeGoals && pred.predAway === m.awayGoals) return 'exact';
  return sign(pred.predHome, pred.predAway) === sign(m.homeGoals, m.awayGoals) ? 'sign' : 'wrong';
};

const emailFromJwt = (jwt) => {
  try { return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || ''; } catch (e) { return ''; }
};

Alpine.data('app', () => ({
  view: 'loading', // loading | login | denied | error | main
  tab: 'giornata',
  me: null,
  config: {},
  players: [],
  currentMatchday: 1,
  lastMatchday: 38,
  md: null,
  mdCache: {},
  selectedDay: null,
  tables: [],
  lbTab: 'Generale',
  hall: [], // Albo d'oro: closed seasons, newest first
  seasonClosed: false, // summer: the season is over and the next one is not loaded yet
  detail: null,
  sheet: null,
  toast: null,
  toastTimer: null,
  refreshing: false,
  showRefresh: false, // the top indicator: shown only if a refresh lasts more than a moment
  refreshTimer: null,
  refreshShownAt: 0,
  followCurrent: true, // true until the user moves to another matchday: then refreshes do not move them back
  mdAt: {}, // matchday -> time it was received from the server
  inflight: {}, // matchdays being downloaded
  offline: !navigator.onLine,
  offset: 0,
  now: Date.now(),
  lastRefresh: 0,
  deniedEmail: '',
  errorText: '',
  gisReady: false,
  pending: {}, // matchId -> { state: 'saving' | 'done', seq, before } for optimistic saves
  saveSeq: 0,
  avatarImgs: {}, // userId -> { ver, img } pictures chosen in the app, kept on the device
  avatarEdit: null,
  history: null, // getHistory response
  histVer: 0,
  histAt: 0,
  garaPhase: 'Generale',
  garaSel: null, // userId highlighted in the charts and shown in the player card
  garaMd: 1, // matchday shown by the race
  garaTimer: null,
  PHASES,
  RACE_ROW,
  mock: MOCK,
  QUICK,
  KIND: { exact: 'Esatto', sign: 'Segno', wrong: 'Sbagliato', miss: 'Non inserito', none: 'In attesa' },

  init() {
    setInterval(() => { this.now = Date.now() + this.offset; }, 1000);
    addEventListener('online', () => { this.offline = false; if (this.view === 'main') this.refresh(); });
    addEventListener('offline', () => { this.offline = true; });
    addEventListener('popstate', () => this.closeOverlays(true));
    addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeOverlays(); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.view === 'main' && Date.now() - this.lastRefresh > 60000) this.refresh();
    });
    if (!MOCK && !/^https:\/\//.test(window.APP_CONFIG.SCRIPT_URL)) {
      this.view = 'error';
      this.errorText = 'Configurazione mancante: SCRIPT_URL in config.js';
      return;
    }
    try { this.avatarImgs = JSON.parse(localStorage.getItem(AVATAR_KEY)) || {}; } catch (e) { this.avatarImgs = {}; }
    if (api.session.get()) {
      try { this.mdCache = JSON.parse(localStorage.getItem(MDS_KEY)) || {}; } catch (e) { this.mdCache = {}; }
      const cached = this.readCache();
      if (cached) this.apply(cached, false);
      this.refresh();
    } else {
      this.showLogin();
    }
  },

  // ---------- data ----------
  readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (e) { return null; }
  },
  writeCache(data) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) { /* storage full: not critical */ }
  },
  syncClock(serverTimeUtc) {
    if (serverTimeUtc) { this.offset = Date.parse(serverTimeUtc) - Date.now(); this.now = Date.now() + this.offset; }
  },
  apply(data, fresh) {
    this.me = data.me;
    this.config = data.config;
    this.players = data.players || [];
    this.currentMatchday = data.currentMatchday;
    this.lastMatchday = data.lastMatchday;
    this.tables = data.leaderboard.tables;
    this.hall = data.leaderboard.hall || [];
    this.seasonClosed = Boolean(data.seasonClosed);
    const md = data.matchday; // always the current matchday
    this.mdCache[md.matchday] = md;
    if (fresh) { this.syncClock(data.serverTimeUtc); this.writeCache(data); this.mdAt[md.matchday] = Date.now(); this.loadAvatars(); }
    if (!this.md || this.followCurrent || this.md.matchday === md.matchday) this.showMatchday(md);
    this.view = 'main';
    if (fresh) this.preload(this.md.matchday);
    if (fresh) { this.histAt = 0; if (this.tab === 'gara') this.loadHistory(); } // new results may change the race
  },
  setMatchday(md) {
    const sameMd = this.md && this.md.matchday === md.matchday;
    this.md = md;
    if (!sameMd || !this.days.some((d) => d.key === this.selectedDay && d.has)) this.pickDay();
  },
  /** Shows a matchday unless a prediction on screen is still being saved (it would flash back for a moment). */
  showMatchday(md) {
    const busy = this.md && this.md.matchday === md.matchday && Object.keys(this.pending).length > 0;
    if (!busy) this.setMatchday(md);
  },
  setRefreshing(on) {
    this.refreshing = on;
    clearTimeout(this.refreshTimer);
    if (on) {
      this.refreshTimer = setTimeout(() => { this.showRefresh = true; this.refreshShownAt = Date.now(); }, 400);
    } else if (this.showRefresh) {
      const left = Math.max(0, 600 - (Date.now() - this.refreshShownAt)); // no flicker: stay at least 0.6 s
      this.refreshTimer = setTimeout(() => { this.showRefresh = false; }, left);
    }
  },
  /** Always asks for the current matchday (also the one saved for the next start), then preloads around the screen. */
  async refresh() {
    this.setRefreshing(true);
    try {
      const data = await api.call('bootstrap', {});
      this.apply(data, true);
      this.lastRefresh = Date.now();
      this.offline = false;
    } catch (e) {
      this.handleError(e);
    } finally {
      this.setRefreshing(false);
    }
  },
  goMatchday(n) {
    if (n < 1 || n > this.lastMatchday) return;
    this.followCurrent = n === this.currentMatchday;
    this.setMatchday(this.mdCache[n] || { matchday: n, phase: '', matches: null });
    this.preload(n);
  },
  /**
   * Downloads in one request the matchdays around `center` that are missing or older than STALE_MS
   * (at most 2 * PRELOAD + 1), in the background: what is already on screen stays usable.
   */
  async preload(center) {
    const lo = Math.max(1, center - PRELOAD);
    const hi = Math.min(this.lastMatchday, center + PRELOAD);
    const need = [];
    for (let n = lo; n <= hi; n++) {
      const stale = !this.mdCache[n] || !this.mdCache[n].matches || Date.now() - (this.mdAt[n] || 0) > STALE_MS;
      if (stale && !this.inflight[n]) need.push(n);
    }
    if (!need.length) return;
    const from = need[0];
    const to = need[need.length - 1];
    for (let n = from; n <= to; n++) this.inflight[n] = true;
    try {
      const data = await api.call('getMatchdays', { from, to });
      this.syncClock(data.serverTimeUtc);
      data.matchdays.forEach((md) => {
        this.mdCache[md.matchday] = md;
        this.mdAt[md.matchday] = Date.now();
        if (this.md && this.md.matchday === md.matchday) this.showMatchday(md);
      });
      this.saveMatchdays();
    } catch (e) {
      if (this.md && !this.md.matches) this.handleError(e); // only if the user is waiting for it
    } finally {
      for (let n = from; n <= to; n++) delete this.inflight[n];
    }
  },
  /** Keeps on the device the matchdays around the current one, for an instant start even offline. */
  saveMatchdays() {
    const keep = {};
    Object.values(this.mdCache).forEach((md) => {
      if (md.matches && Math.abs(md.matchday - this.currentMatchday) <= PRELOAD + 1) keep[md.matchday] = md;
    });
    try { localStorage.setItem(MDS_KEY, JSON.stringify(keep)); } catch (e) { /* storage full: not critical */ }
  },
  handleError(e) {
    if (e.code === 'INVALID_TOKEN') { this.showLogin('Sessione scaduta: accedi di nuovo'); return; }
    if (e.code === 'NOT_AUTHORIZED') { this.view = 'denied'; return; }
    if (e.code === 'NETWORK') {
      this.offline = true;
      if (this.view === 'loading') { this.view = 'error'; this.errorText = 'Connessione assente. Riprova quando sei online.'; }
      return;
    }
    if (this.view === 'loading') { this.view = 'error'; this.errorText = e.message || 'Errore del server'; return; }
    this.showToast(e.message || 'Errore', 'err');
  },

  // ---------- login ----------
  showLogin(message) {
    this.view = 'login';
    if (message) this.showToast(message, 'err');
  },
  /** Called by x-init each time the login screen appears, so the button is there after logout too. */
  renderGoogle(el) {
    const gis = window.google && window.google.accounts && window.google.accounts.id;
    if (!gis) { setTimeout(() => this.renderGoogle(el), 200); return; }
    if (!el.isConnected) return;
    if (!this.gisReady) {
      gis.initialize({ client_id: window.APP_CONFIG.GOOGLE_CLIENT_ID, callback: (r) => this.onGoogle(r.credential) });
      this.gisReady = true;
    }
    el.replaceChildren();
    gis.renderButton(el, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', locale: 'it', width: Math.min(400, el.offsetWidth || 300) });
  },
  async onGoogle(credential) {
    this.deniedEmail = emailFromJwt(credential);
    this.view = 'loading';
    try {
      const data = await api.call('bootstrap', {}, credential);
      this.apply(data, true);
      this.lastRefresh = Date.now();
    } catch (e) {
      this.handleError(e);
      if (this.view === 'loading') this.showLogin();
    }
  },
  logout() {
    api.session.clear();
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(AVATAR_KEY);
    localStorage.removeItem(MDS_KEY);
    localStorage.removeItem(HIST_KEY);
    this.stopGara();
    this.avatarImgs = {};
    if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect();
    this.sheet = null; this.detail = null;
    this.showLogin(); // leave the main screen first, then clear its data
    this.$nextTick(() => Object.assign(this, { me: null, md: null, mdCache: {}, mdAt: {}, followCurrent: true, tables: [], hall: [], seasonClosed: false, lbTab: 'Generale', tab: 'giornata', history: null, histAt: 0, garaSel: null, garaPhase: 'Generale' }));
  },

  // ---------- matchday & days ----------
  /** Days of the matchday split in the normal week and far away days (rescheduled matches, "recuperi"). */
  get dayGroups() {
    const ms = (this.md && this.md.matches) || [];
    const keys = [...new Set(ms.map((m) => dayKey(m.kickoffUtc)))].sort();
    if (!keys.length) return { main: [], extra: [] };
    const all = ms.map((m) => dayKey(m.kickoffUtc)).sort();
    const median = keyToDate(all[Math.floor(all.length / 2)]).getTime();
    const near = (k) => Math.abs(keyToDate(k).getTime() - median) <= 6 * DAY_MS;
    return { main: keys.filter(near), extra: keys.filter((k) => !near(k)) };
  },
  get mdRange() {
    const { main, extra } = this.dayGroups;
    if (!main.length) return '';
    const [a, b] = [keyToDate(main[0]), keyToDate(main[main.length - 1])];
    const month = (d) => MONTHS[d.getUTCMonth()];
    let s;
    if (main[0] === main[main.length - 1]) s = `${a.getUTCDate()} ${month(a)}`;
    else s = month(a) === month(b) ? `${a.getUTCDate()}–${b.getUTCDate()} ${month(b)}` : `${a.getUTCDate()} ${month(a)} – ${b.getUTCDate()} ${month(b)}`;
    if (!extra.length) return s;
    return `${s} · recuperi ${extra.map((k) => { const d = keyToDate(k); return `${d.getUTCDate()} ${month(d).slice(0, 3)}`; }).join(', ')}`;
  },
  get days() {
    const ms = (this.md && this.md.matches) || [];
    const { main, extra } = this.dayGroups;
    if (!main.length) return [];
    const day = (d, isExtra) => {
      const key = dateToKey(d);
      const dayMs = ms.filter((m) => dayKey(m.kickoffUtc) === key);
      const scored = dayMs.filter((m) => m.myPrediction && m.myPrediction.points !== null && m.homeGoals !== null);
      return {
        key, dn: WEEKDAYS[d.getUTCDay()], dd: d.getUTCDate(), has: dayMs.length > 0, extra: isExtra,
        mo: MONTHS[d.getUTCMonth()].slice(0, 3),
        pts: scored.length ? scored.reduce((s, m) => s + m.myPrediction.points, 0) : null,
      };
    };
    const first = keyToDate(main[0]);
    const monday = new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * DAY_MS);
    const last = keyToDate(main[main.length - 1]);
    const end = new Date(Math.max(monday.getTime() + 6 * DAY_MS, last.getTime()));
    const out = [];
    for (let d = monday; d <= end; d = new Date(d.getTime() + DAY_MS)) out.push(day(d, false));
    // A rescheduled match keeps its matchday: its day is added at the edge of the week, not as weeks of empty days.
    extra.forEach((k) => { const e = day(keyToDate(k), true); if (k < out[0].key) out.unshift(e); else out.push(e); });
    return out;
  },
  pickDay() {
    const ms = (this.md && this.md.matches) || [];
    if (!ms.length) { this.selectedDay = null; return; }
    const keys = [...new Set(ms.map((m) => dayKey(m.kickoffUtc)))].sort();
    const today = fmtKey.format(new Date(this.now));
    const pending = ms.filter((m) => m.homeGoals === null && !['CANCELLED'].includes(m.status)).map((m) => dayKey(m.kickoffUtc)).sort();
    this.selectedDay = keys.includes(today) ? today : (pending[0] || keys[keys.length - 1]);
  },
  get dayMatches() {
    const ms = (this.md && this.md.matches) || [];
    return ms.filter((m) => dayKey(m.kickoffUtc) === this.selectedDay);
  },
  get dayTitle() {
    if (!this.selectedDay) return '';
    const d = keyToDate(this.selectedDay);
    if (this.dayGroups.extra.includes(this.selectedDay)) return `${WEEKDAYS_LONG[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
    return `${WEEKDAYS_LONG[d.getUTCDay()]} ${d.getUTCDate()}`;
  },
  get daySubtitle() {
    const ms = this.dayMatches;
    const todo = ms.filter((m) => this.state(m) === 'open').length;
    const n = `${ms.length} ${ms.length === 1 ? 'partita' : 'partite'}`;
    const rec = this.dayGroups.extra.includes(this.selectedDay) ? 'Recupero · ' : '';
    return rec + (todo ? `${n} · ${todo} da pronosticare` : n);
  },

  // ---------- match helpers ----------
  isLocked(m) {
    if (m.status === 'POSTPONED') return false;
    return m.locked || (m.lockAtUtc && this.now >= Date.parse(m.lockAtUtc));
  },
  state(m) {
    if (m.status === 'CANCELLED') return 'cancelled';
    if (m.homeGoals !== null && m.homeGoals !== undefined) return 'result';
    if (this.isLocked(m)) return 'started';
    if (m.status === 'POSTPONED') return 'postponed';
    return m.myPrediction ? 'mine' : 'open';
  },
  isLive(m) { return LIVE.includes(m.status); },
  time(m) { return fmtTime.format(new Date(m.kickoffUtc)); },
  longDate(m) { const s = fmtLong.format(new Date(m.kickoffUtc)); return `${s.charAt(0).toUpperCase()}${s.slice(1)} · ${this.time(m)}`; },
  closesIn(m) {
    if (!m.lockAtUtc) return '';
    const ms = Date.parse(m.lockAtUtc) - this.now;
    if (ms <= 0) return 'adesso';
    const d = Math.floor(ms / DAY_MS); const h = Math.floor(ms / 3600000) % 24; const min = Math.floor(ms / 60000) % 60; const s = Math.floor(ms / 1000) % 60;
    if (d > 0) return `${d}g ${h}h`;
    if (h > 0) return `${h}h ${min}m`;
    return min > 0 ? `${min}m ${s}s` : `${s}s`;
  },
  predText(p) { return p && p.predHome !== null ? `${p.predHome}-${p.predAway}` : '—'; },
  myKind(m) { return kindOf(m.myPrediction, m); },
  tapMatch(m) {
    const s = this.state(m);
    if (s === 'open' || s === 'mine' || s === 'postponed') this.openSheet(m);
    else this.openDetail(m);
  },

  // ---------- overlays ----------
  pushOverlay() { history.pushState({ overlay: true }, ''); },
  closeOverlays(fromPopstate = false) {
    if (!this.sheet && !this.detail && !this.avatarEdit) return;
    this.sheet = null;
    this.detail = null;
    this.avatarEdit = null;
    if (!fromPopstate && history.state && history.state.overlay) history.back();
  },
  openSheet(m) {
    const p = m.myPrediction;
    this.sheet = { m, home: p ? p.predHome : 0, away: p ? p.predAway : 0, saving: false, bump: '' };
    this.pushOverlay();
  },
  step(side, delta) {
    const s = this.sheet;
    s[side] = Math.min(20, Math.max(0, s[side] + delta));
    s.bump = '';
    this.$nextTick(() => { s.bump = side; });
  },
  pick(h, a) { this.sheet.home = h; this.sheet.away = a; },
  /**
   * Optimistic save: the card shows the new prediction at once and the request runs in the background.
   * If the server refuses (match started, no network...) the card goes back to the previous prediction.
   * The device cache is updated only after the server confirms.
   */
  save() {
    const s = this.sheet;
    if (!s) return;
    const m = s.m;
    if (this.isLocked(m)) { this.closeOverlays(); this.showToast('Troppo tardi: la partita è iniziata', 'err'); return; }
    const before = this.pending[m.matchId] && this.pending[m.matchId].before !== undefined ? this.pending[m.matchId].before : m.myPrediction;
    const seq = (this.saveSeq += 1);
    const pred = { predHome: s.home, predAway: s.away };
    m.myPrediction = { ...pred, points: null };
    this.pending = { ...this.pending, [m.matchId]: { state: 'saving', seq, before } };
    this.closeOverlays();
    api.call('savePrediction', { matchId: m.matchId, ...pred }).then(() => {
      if ((this.pending[m.matchId] || {}).seq !== seq) return; // a newer save of the same match is running
      this.pending = { ...this.pending, [m.matchId]: { state: 'done', seq } };
      this.persistMatchday();
      setTimeout(() => {
        if ((this.pending[m.matchId] || {}).seq !== seq) return;
        const { [m.matchId]: drop, ...rest } = this.pending;
        this.pending = rest;
      }, 2200);
    }).catch((e) => {
      if ((this.pending[m.matchId] || {}).seq !== seq) return;
      m.myPrediction = before;
      const { [m.matchId]: drop, ...rest } = this.pending;
      this.pending = rest;
      const what = `${m.homeTeam}-${m.awayTeam}`;
      if (e.code === 'LOCKED') { this.showToast(`${what}: troppo tardi, la partita è iniziata`, 'err'); this.mdAt[this.md.matchday] = 0; this.preload(this.md.matchday); return; }
      if (e.code === 'NETWORK') { this.offline = true; this.showToast(`${what}: non salvato, sei offline`, 'err'); return; }
      if (e.code === 'INVALID_TOKEN' || e.code === 'NOT_AUTHORIZED') { this.handleError(e); return; }
      this.showToast(`${what}: non salvato, riprova`, 'err');
    });
  },
  persistMatchday() {
    const cached = this.readCache();
    if (cached && cached.matchday.matchday === this.md.matchday) { cached.matchday = JSON.parse(JSON.stringify(this.md)); this.writeCache(cached); }
    this.saveMatchdays();
  },
  openDetail(m) { this.detail = m; this.pushOverlay(); },
  get detailRows() {
    const m = this.detail;
    if (!m || !this.me) return [];
    const rows = [];
    if (m.myPrediction) rows.push({ userId: this.me.userId, name: this.me.nickname, nickname: 'Tu', me: true, ...m.myPrediction });
    (m.others || []).forEach((o) => rows.push({ ...o, name: o.nickname, me: false }));
    const seen = new Set(rows.map((r) => r.userId));
    this.players.filter((p) => !seen.has(p.userId)).forEach((p) => {
      const me = p.userId === this.me.userId;
      rows.push({ userId: p.userId, name: p.nickname, nickname: me ? 'Tu' : p.nickname, me, predHome: null, predAway: null, points: null });
    });
    const order = { exact: 0, sign: 1, none: 1, wrong: 2, miss: 3 };
    return rows.map((r) => ({ ...r, kind: kindOf(r, m) }))
      .sort((a, b) => order[a.kind] - order[b.kind] || (b.points || 0) - (a.points || 0) || a.nickname.localeCompare(b.nickname));
  },
  get detailCounts() {
    const c = { exact: 0, sign: 0, wrong: 0, miss: 0 };
    this.detailRows.forEach((r) => { if (c[r.kind] !== undefined) c[r.kind] += 1; });
    return c;
  },

  // ---------- profile pictures ----------
  /** Downloads the pictures chosen in the app only when a version differs from the one on the device. */
  async loadAvatars() {
    const stale = this.players.some((p) => p.avatarVer && (this.avatarImgs[p.userId] || {}).ver !== p.avatarVer);
    if (!stale) return;
    try {
      const imgs = await api.call('getAvatars');
      const next = {};
      this.players.forEach((p) => { if (p.avatarVer && imgs[p.userId]) next[p.userId] = { ver: p.avatarVer, img: imgs[p.userId] }; });
      this.avatarImgs = next;
      this.saveAvatarImgs();
    } catch (e) { /* not critical: initials are shown */ }
  },
  saveAvatarImgs() {
    try { localStorage.setItem(AVATAR_KEY, JSON.stringify(this.avatarImgs)); } catch (e) { /* storage full */ }
  },
  /** Picture of a player by nickname (leaderboard rows only have the nickname). */
  pic(nickname) {
    const p = this.players.find((x) => x.nickname === nickname) || (this.me && this.me.nickname === nickname ? this.me : null);
    if (!p) return '';
    if (p.avatar) return p.avatar;
    const local = this.avatarImgs[p.userId];
    return p.avatarVer && local && local.ver === p.avatarVer ? local.img : '';
  },
  avStyle(nickname) {
    const url = this.pic(nickname);
    const bg = `background-color:${this.color(nickname)}`;
    return url ? `${bg};background-image:url("${url.replace(/["\\\n]/g, '')}")` : bg;
  },
  pickPhoto() { this.$refs.photo.value = ''; this.$refs.photo.click(); },
  /** Crops the chosen photo to a centred square, scales it to AVATAR_PX and compresses it (about 5-15 KB). */
  async onPhoto(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { this.showToast('Scegli un\'immagine', 'err'); return; }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = AVATAR_PX; canvas.height = AVATAR_PX;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
      let data = canvas.toDataURL('image/jpeg', 0.82);
      if (data.length > 38000) data = canvas.toDataURL('image/jpeg', 0.6);
      if (!this.avatarEdit) this.pushOverlay();
      this.avatarEdit = { img: data, saving: false };
    } catch (e) {
      this.showToast('Impossibile leggere questa immagine', 'err');
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  async saveAvatar(image) {
    if (this.avatarEdit) this.avatarEdit.saving = true;
    try {
      const res = await api.call('saveAvatar', { image });
      const apply = (p) => { if (p) Object.assign(p, { avatar: res.avatar, avatarVer: res.avatarVer }); };
      apply(this.players.find((p) => p.userId === this.me.userId));
      apply(this.me);
      const imgs = { ...this.avatarImgs };
      if (res.avatarVer && res.image) imgs[this.me.userId] = { ver: res.avatarVer, img: res.image };
      else delete imgs[this.me.userId];
      this.avatarImgs = imgs;
      this.saveAvatarImgs();
      const cached = this.readCache();
      if (cached) { cached.me = this.me; cached.players = this.players; this.writeCache(cached); }
      this.closeOverlays();
      this.showToast(image ? 'Foto profilo aggiornata' : 'Foto rimossa', 'ok');
    } catch (e) {
      if (this.avatarEdit) this.avatarEdit.saving = false;
      this.handleError(e);
    }
  },

  // ---------- leaderboard & profile ----------
  openTab(t) {
    if (t !== 'gara') this.stopGara();
    this.tab = t;
    scrollTo({ top: 0 });
    if (t === 'gara') this.loadHistory();
    if (t === 'classifica' && !MOCK) {
      api.call('getLeaderboard').then((d) => { this.tables = d.tables; this.hall = d.hall || []; }).catch((e) => this.handleError(e));
    }
  },
  /** Last closed season and its general podium (summer card). */
  get lastSeason() { return this.hall[0] || null; },
  get lastPodium() {
    const s = this.lastSeason;
    if (!s) return [];
    const t = s.tables.find((x) => x.name === 'Generale') || s.tables[0];
    return t ? t.podium : [];
  },
  medal(i) { return ['🥇', '🥈', '🥉'][i] || ''; },
  openHall() { this.lbTab = 'Albo'; this.openTab('classifica'); },
  get table() { const t = this.tables.find((x) => x.name === this.lbTab); return t ? t.rows : []; },
  get podium() { const r = this.table; return r.length >= 3 ? [r[1], r[0], r[2]] : []; },
  get rest() { return this.table.length >= 3 ? this.table.slice(3) : this.table; },
  get myRow() { const t = this.tables.find((x) => x.name === 'Generale'); return t ? t.rows.find((r) => r.me) : null; },
  get bonusText() {
    const p = this.config.perfectMatchdayPoints;
    return p ? `tutti i segni giusti in una giornata valgono ${p} punti fissi (gli esatti non si sommano)` : 'nessun bonus attivo';
  },
  perfectLabel(n) { return n === 1 ? '★ 1 perfetta' : `★ ${n} perfette`; },

  // ---------- gara (race) ----------
  setHistory(h) {
    this.history = h;
    this.histVer += 1;
    this.garaMd = this.garaData ? this.garaData.to : 1;
  },
  loadHistory() {
    if (!this.garaSel && this.me) this.garaSel = this.me.userId;
    if (!this.history) {
      try {
        const h = JSON.parse(localStorage.getItem(HIST_KEY));
        // a copy that does not include me belongs to someone else (or to old test data): ignore it
        if (h && h.players && this.me && h.players.some((p) => p.userId === this.me.userId)) this.setHistory(h);
      } catch (e) { /* no copy on the device */ }
    }
    if (Date.now() - this.histAt < HIST_STALE_MS) return;
    api.call('getHistory').then((h) => {
      this.histAt = Date.now();
      const playing = Boolean(this.garaTimer);
      const md = this.garaMd;
      this.setHistory(h);
      if (playing) this.garaMd = md; // do not jump while the replay runs
      try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch (e) { /* storage full: not critical */ }
    }).catch((e) => this.handleError(e));
  },
  setGaraPhase(p) {
    this.stopGara();
    this.garaPhase = p;
    this.garaMd = this.garaData ? this.garaData.to : 1;
  },
  /** Matchday range of the chosen phase that already has results, or null. */
  get garaRange() {
    const h = this.history;
    if (!h || !h.lastMatchday) return null;
    if (this.garaPhase === 'Generale') return [1, h.lastMatchday];
    const p = (h.phases || []).find((x) => x.phase === this.garaPhase);
    if (!p) return null;
    const to = Math.min(p.toMatchday, h.lastMatchday);
    return to >= p.fromMatchday ? [p.fromMatchday, to] : null;
  },
  get garaEmptyText() {
    const p = this.history && (this.history.phases || []).find((x) => x.phase === this.garaPhase);
    return p ? `La ${p.phase} inizia alla ${p.fromMatchday}ª giornata: qui comparirà la sua gara.` : 'Ancora nessun risultato: la gara parte con la prima giornata.';
  },
  /** Cumulative points and positions per matchday (ties: points, then exact results, then Users order, like the leaderboard). */
  get garaData() {
    const r = this.garaRange;
    if (!r) return null;
    const key = `${this.histVer}|${r[0]}|${r[1]}`;
    if (garaCache.key === key) return garaCache.data;
    const [from, to] = r;
    const series = this.history.players.map((p, idx) => {
      const cum = []; const cumE = []; const pts = [];
      let c = 0; let e = 0;
      for (let md = from; md <= to; md++) {
        c += p.points[md - 1] || 0; e += p.exact[md - 1] || 0;
        cum.push(c); cumE.push(e); pts.push(p.points[md - 1] || 0);
      }
      return { userId: p.userId, nickname: p.nickname, idx, cum, cumE, pts, perfect: p.perfect.filter((m) => m >= from && m <= to) };
    });
    const pos = [];
    for (let i = 0; i <= to - from; i++) {
      const order = [...series].sort((a, b) => b.cum[i] - a.cum[i] || b.cumE[i] - a.cumE[i] || a.idx - b.idx);
      pos.push(Object.fromEntries(order.map((s, k) => [s.userId, k + 1])));
    }
    garaCache = { key, data: { from, to, series, pos } };
    return garaCache.data;
  },
  get garaRows() {
    const d = this.garaData;
    if (!d) return [];
    const i = Math.min(Math.max(this.garaMd, d.from), d.to) - d.from;
    const max = Math.max(1, ...d.series.map((s) => s.cum[d.to - d.from]));
    return d.series.map((s) => {
      const p = d.pos[i][s.userId];
      const prev = i ? d.pos[i - 1][s.userId] : p;
      return { userId: s.userId, nickname: s.nickname, pos: p, move: prev - p, pts: s.cum[i], width: Math.max(22, (s.cum[i] / max) * 100) };
    });
  },
  get garaLegend() {
    const d = this.garaData;
    return d ? [...d.series].sort((a, b) => d.pos[d.to - d.from][a.userId] - d.pos[d.to - d.from][b.userId]) : [];
  },
  get garaPlayer() {
    const d = this.garaData;
    if (!d) return null;
    const s = d.series.find((x) => x.userId === this.garaSel) || d.series[0];
    if (!s) return null;
    const last = d.to - d.from;
    const best = Math.max(...s.pts);
    const bestMd = d.from + s.pts.indexOf(best);
    const top = Math.max(1, Number(this.config.perfectMatchdayPoints) || 0, ...d.series.flatMap((x) => x.pts));
    return {
      userId: s.userId,
      nickname: s.nickname,
      label: this.me && s.userId === this.me.userId ? 'Tu' : s.nickname,
      total: s.cum[last],
      pos: d.pos[last][s.userId],
      best,
      bestMd,
      avg: (s.cum[last] / (last + 1)).toFixed(1).replace('.', ','),
      perfect: s.perfect.length,
      overtakes: d.pos.reduce((n, p, i) => (i && p[s.userId] < d.pos[i - 1][s.userId] ? n + 1 : n), 0),
      bars: s.pts.map((v, i) => ({ md: d.from + i, v, h: Math.max(4, (v / top) * 100), perfect: s.perfect.includes(d.from + i), best: d.from + i === bestMd })),
    };
  },
  playGara() {
    const d = this.garaData;
    if (!d) return;
    if (this.garaTimer) { this.stopGara(); return; }
    if (this.garaMd >= d.to) this.garaMd = d.from;
    this.garaTimer = setInterval(() => {
      const now = this.garaData;
      if (!now || this.garaMd >= now.to) { this.stopGara(); return; }
      this.garaMd += 1;
    }, REPLAY_MS);
  },
  stopGara() {
    clearInterval(this.garaTimer);
    this.garaTimer = null;
  },
  /** Draws the two SVG charts (called by x-effect when the data or the highlighted player change). */
  drawGara(d, sel) {
    const lines = this.$refs.garaLines;
    const bump = this.$refs.garaBump;
    if (!lines || !bump) return;
    lines.replaceChildren();
    bump.replaceChildren();
    if (!d) return;
    const n = d.to - d.from + 1;
    const order = [...d.series].sort((a, b) => (a.userId === sel) - (b.userId === sel)); // highlighted line on top
    const pick = (s) => () => { this.garaSel = s.userId; };
    const short = (s) => (this.me && s.userId === this.me.userId ? 'TU' : this.initials(s.nickname));

    // cumulative points
    {
      const W = 330; const H = 190; const L = 26; const R = 10; const T = 12; const B = 22;
      const max = Math.max(20, Math.ceil(Math.max(...d.series.map((s) => s.cum[n - 1])) / 20) * 20);
      const step = max > 120 ? 40 : 20;
      const x = (i) => L + (i / n) * (W - L - R); // i = matchdays played in the range (0 = start)
      const y = (v) => T + (1 - v / max) * (H - T - B);
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': 'Punti giornata dopo giornata' });
      for (let v = 0; v <= max; v += step) {
        svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'rgba(255,255,255,.08)' }));
        svg.appendChild(svgEl('text', { ...AXIS, x: L - 5, y: y(v) + 3, 'text-anchor': 'end' }, String(v)));
      }
      ticks(d.from, d.to).forEach((md) => svg.appendChild(svgEl('text', { ...AXIS, x: x(md - d.from + 1), y: H - 6, 'text-anchor': 'middle' }, `${md}ª`)));
      order.forEach((s) => {
        const pts = [0, ...s.cum];
        const path = svgEl('path', { d: pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '), class: `gl ${s.userId === sel ? 'hi' : ''}`, stroke: this.color(s.nickname) });
        path.addEventListener('click', pick(s));
        svg.appendChild(path);
        s.perfect.forEach((md) => svg.appendChild(svgEl('text', { x: x(md - d.from + 1), y: y(pts[md - d.from + 1]) - 6, 'text-anchor': 'middle', 'font-size': 11, fill: '#ffd24a', opacity: s.userId === sel ? 1 : 0.35 }, '★')));
        if (s.userId === sel) svg.appendChild(svgEl('circle', { cx: x(n), cy: y(pts[n]), r: 4, fill: this.color(s.nickname) }));
      });
      lines.appendChild(svg);
    }

    // positions over time
    {
      const W = 330; const H = 30 + d.series.length * 24; const L = 18; const R = 34; const T = 12; const B = 20;
      const x = (i) => (n === 1 ? (L + W - R) / 2 : L + (i / (n - 1)) * (W - L - R));
      const y = (p) => T + ((p - 1) / Math.max(1, d.series.length - 1)) * (H - T - B);
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': 'Classifica nel tempo' });
      for (let p = 1; p <= d.series.length; p++) svg.appendChild(svgEl('text', { ...AXIS, x: 4, y: y(p) + 3 }, String(p)));
      ticks(d.from, d.to).forEach((md) => svg.appendChild(svgEl('text', { ...AXIS, x: x(md - d.from), y: H - 5, 'text-anchor': 'middle' }, `${md}ª`)));
      order.forEach((s) => {
        const pts = d.pos.map((p, i) => [x(i), y(p[s.userId])]);
        const path = svgEl('path', { d: pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join(' '), class: `gl ${s.userId === sel ? 'hi' : ''}`, stroke: this.color(s.nickname) });
        path.addEventListener('click', pick(s));
        svg.appendChild(path);
        const [ex, ey] = pts[pts.length - 1];
        const g = svgEl('g', { class: 'gend', opacity: s.userId === sel ? 1 : 0.75 });
        g.appendChild(svgEl('circle', { cx: ex + 15, cy: ey, r: 10, fill: this.color(s.nickname) }));
        g.appendChild(svgEl('text', { x: ex + 15, y: ey + 3.2, 'text-anchor': 'middle', 'font-size': 8.5, 'font-weight': 700, fill: '#06110b' }, short(s)));
        g.addEventListener('click', pick(s));
        svg.appendChild(g);
      });
      bump.appendChild(svg);
    }
  },

  // ---------- ui helpers ----------
  color(id) { return COLORS[hash(id) % COLORS.length]; },
  initials(name) { return String(name || '?').slice(0, 2).toUpperCase(); },
  showToast(text, kind = 'ok') {
    clearTimeout(this.toastTimer);
    this.toast = { text, kind, id: Date.now() };
    this.toastTimer = setTimeout(() => { this.toast = null; }, 2800);
  },
}));

window.Alpine = Alpine;
Alpine.start();

// Installable app (PWA): the service worker caches only static files, never API data.
if ('serviceWorker' in navigator && !MOCK && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* the app works without it */ });
}
