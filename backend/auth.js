/**
 * Identity: Google ID token (from Google Identity Services) verified with Google's tokeninfo endpoint,
 * then the email is looked up in the Users whitelist. Tokens are never logged; the cache key is a hash.
 */
const Auth = (() => {
  const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
  const MAX_CACHE_SECONDS = 21600; // CacheService limit
  const LOGIN_WRITE_SECONDS = 21600;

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

  /** Returns the Users entry { userId, nickname, role, email, row, ... } or fails with NOT_AUTHORIZED. */
  const authenticate = (idToken) => {
    const email = verifyToken(idToken);
    const snapshot = Store.get();
    const found = snapshot.users.find((u) => u.email === email);
    if (!found || !found.active) Api.fail('NOT_AUTHORIZED', 'Account non abilitato');
    return { ...found, lastLoginCol: snapshot.usersLastLoginCol };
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

  return { authenticate, touchLogin };
})();
