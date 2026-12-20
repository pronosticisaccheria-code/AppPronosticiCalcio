/**
 * Web app entry points (INIT §4). Always POST text/plain with a JSON body:
 *   { action, token, payload }  ->  { ok: true, data, session? } | { ok: false, error: { code, message } }
 * `token` is a Google ID token or a session token; `session` is a new session token to store on the device.
 * Every check (identity, whitelist, lock, visibility, admin role) happens here on the server.
 */
const Api = (() => {
  const VERSION = '1';
  const MAX_BODY = 60000; // a profile picture is up to 40,000 characters

  /** Throws an error that is returned to the client as-is. */
  const fail = (code, message) => {
    const e = new Error(message);
    e.apiCode = code;
    throw e;
  };

  const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const ACTIONS = {
    bootstrap: (user, payload) => {
      const data = Views.bootstrap(user, payload);
      Auth.touchLogin(user); // after the reads: a write makes the sheet recalculate
      return data;
    },
    getMatchday: (user, payload) => Views.matchday(user, payload),
    getMatchdays: (user, payload) => Views.matchdays(user, payload),
    savePrediction: (user, payload) => Predictions.save(user, payload),
    getLeaderboard: (user) => Leaderboard.read(user),
    getHistory: () => Views.history(),
    saveAvatar: (user, payload) => Avatars.save(user, payload),
    getAvatars: () => Avatars.all(),
    adminSync: (user) => {
      if (user.role !== 'admin') fail('FORBIDDEN', 'Solo per admin');
      return { report: Sync.run({ source: `admin ${user.userId}` }) };
    },
  };

  const handle = (e) => {
    try {
      const body = e && e.postData && e.postData.contents;
      if (!body || body.length > MAX_BODY) fail('VALIDATION', 'Richiesta vuota o troppo grande');
      let request;
      try {
        request = JSON.parse(body);
      } catch (err) {
        fail('VALIDATION', 'JSON non valido');
      }
      const action = request && request.action;
      if (action === 'ping') return { ok: true, data: { version: VERSION, serverTimeUtc: nowIso() } };
      if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) fail('VALIDATION', 'Azione sconosciuta');
      const payload = request.payload && typeof request.payload === 'object' ? request.payload : {};
      const user = Auth.authenticate(request.token || request.idToken);
      const response = { ok: true, data: ACTIONS[action](user, payload) };
      if (user.session) response.session = user.session;
      return response;
    } catch (err) {
      if (err.apiCode) return { ok: false, error: { code: err.apiCode, message: err.message } };
      try { Sheets.log('ERROR', 'api', err.stack || err.message); } catch (ignored) { /* logging must not hide the error */ }
      return { ok: false, error: { code: 'INTERNAL', message: 'Errore interno' } };
    }
  };

  const output = (obj) => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);

  return { VERSION, fail, handle, output, nowIso };
})();

function doGet() {
  return Api.output({ ok: true, data: { status: 'ok', version: Api.VERSION, serverTimeUtc: Api.nowIso() } });
}

function doPost(e) {
  return Api.output(Api.handle(e));
}
