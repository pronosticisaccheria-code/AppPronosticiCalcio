/**
 * Identity, two kinds of token (never logged):
 * - Google ID token (Google Identity Services), verified with Google's tokeninfo endpoint, then the email
 *   is looked up in the Users whitelist;
 * - session token issued by this backend after a Google login ("remember this device", THINKING D-21):
 *   "s1.<base64 {u: userId, e: expirySeconds}>.<HMAC-SHA256>", signed with Script Property SESSION_SECRET.
 * Whitelist and `active` are checked on every request with either token.
 */
const Auth = (() => {
  const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
  const MAX_CACHE_SECONDS = 21600; // CacheService limit
  const LOGIN_WRITE_SECONDS = 21600;
  const SESSION_PREFIX = 's1.';
  const SESSION_DAYS = 60;
  const RENEW_DAYS = 15;

  const sessionSecret = () => PropertiesService.getScriptProperties().getProperty('SESSION_SECRET');
  const sign = (text, secret) => Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, secret));

  const issueSession = (userId) => {
    const secret = sessionSecret();
    if (!secret) return null;
    const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
    const body = SESSION_PREFIX + Utilities.base64EncodeWebSafe(JSON.stringify({ u: userId, e: exp }));
    return `${body}.${sign(body, secret)}`;
  };

  /** Returns { userId, exp } of a valid session token or fails with INVALID_TOKEN. */
  const verifySession = (token) => {
    const secret = sessionSecret();
    const dot = token.lastIndexOf('.');
    const body = token.slice(0, dot);
    if (!secret || dot <= SESSION_PREFIX.length || sign(body, secret) !== token.slice(dot + 1)) Api.fail('INVALID_TOKEN', 'Sessione non valida');
    let data;
    try {
      data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(body.slice(SESSION_PREFIX.length))).getDataAsString());
    } catch (e) {
      Api.fail('INVALID_TOKEN', 'Sessione non valida');
    }
    if (!data || typeof data.u !== 'string' || !(Number(data.e) > Date.now() / 1000)) Api.fail('INVALID_TOKEN', 'Sessione scaduta');
    return { userId: data.u, exp: Number(data.e) };
  };

  const sha256 = (text) => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text)
    .map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');

  /** Returns the verified, lower-case email of the token owner. */
  const verifyToken = (idToken) => {
    if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 4096) Api.fail('INVALID_TOKEN', 'Token mancante');
    const cache = CacheService.getScriptCache();
    const cacheKey = `tok_${sha256(idToken)}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    let response;
    try {
      response = UrlFetchApp.fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, { muteHttpExceptions: true });
    } catch (e) {
      Api.fail('BUSY', 'Verifica del login non disponibile, riprova');
    }
    if (response.getResponseCode() !== 200) Api.fail('INVALID_TOKEN', 'Token non valido o scaduto');

    const info = JSON.parse(response.getContentText());
    const clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
    const nowSec = Math.floor(Date.now() / 1000);
    const valid = clientId && info.aud === clientId && ISSUERS.includes(info.iss)
      && Number(info.exp) > nowSec && String(info.email_verified) === 'true' && info.email;
    if (!valid) Api.fail('INVALID_TOKEN', 'Token non valido o scaduto');

    const email = String(info.email).trim().toLowerCase();
    const ttl = Math.min(Number(info.exp) - nowSec - 30, MAX_CACHE_SECONDS);
    if (ttl > 0) cache.put(cacheKey, email, ttl);
    return email;
  };

  /**
   * Returns the Users entry { userId, nickname, role, email, row, ... } plus `session`, a new session token
   * when one should be handed to the client (after a Google login or when the current one is close to expiry).
   * Fails with INVALID_TOKEN or NOT_AUTHORIZED.
   */
  const authenticate = (token) => {
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) Api.fail('INVALID_TOKEN', 'Token mancante');
    const snapshot = Store.get();
    let found;
    let session = null;
    if (token.startsWith(SESSION_PREFIX)) {
      const s = verifySession(token);
      found = snapshot.users.find((u) => u.userId === s.userId);
      if (found && s.exp - Date.now() / 1000 < RENEW_DAYS * 86400) session = issueSession(found.userId);
    } else {
      const email = verifyToken(token);
      found = snapshot.users.find((u) => u.email === email);
      if (found) session = issueSession(found.userId);
    }
    if (!found || !found.active) Api.fail('NOT_AUTHORIZED', 'Account non abilitato');
    return { ...found, lastLoginCol: snapshot.usersLastLoginCol, session };
  };

  /** Writes lastLoginAt at most every LOGIN_WRITE_SECONDS per user (a write makes the sheet recalculate). */
  const touchLogin = (user) => {
    if (!user.lastLoginCol) return;
    const key = `login_${user.userId}`;
    const cache = CacheService.getScriptCache();
    if (cache.get(key)) return;
    Sheets.sheet('Users').getRange(user.row, user.lastLoginCol).setNumberFormat('@').setValue(Api.nowIso());
    cache.put(key, '1', LOGIN_WRITE_SECONDS);
  };

  /** Creates SESSION_SECRET if missing (setup). Changing it logs every device out. */
  const ensureSecret = () => {
    if (sessionSecret()) return false;
    PropertiesService.getScriptProperties().setProperty('SESSION_SECRET', Utilities.getUuid() + Utilities.getUuid());
    return true;
  };

  return { authenticate, touchLogin, ensureSecret };
})();
