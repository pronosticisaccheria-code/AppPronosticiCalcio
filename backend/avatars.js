/**
 * Profile pictures, kept in the Users column `avatarUrl` (no external storage):
 * - a small picture chosen in the app, stored as a data URL (about 5-15 KB, cell limit 50,000 characters);
 * - an https link typed in the sheet by hand;
 * - "none" or empty: initials.
 * The snapshot keeps only links and a short version of each data picture; the pictures themselves
 * are sent by `getAvatars`, which the app calls only when a version changes.
 */
const Avatars = (() => {
  const MAX_CHARS = 40000;
  const DATA_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const NONE = 'none';

  const digest = (text) => Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text)
    .slice(0, 6).map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');

  /** Pure: what the snapshot and the API keep of an avatarUrl cell. */
  const summarize = (value, hash) => {
    const v = String(value || '').trim();
    if (DATA_RE.test(v)) return { avatar: null, avatarVer: hash(v) };
    if (/^https:\/\/\S+$/.test(v)) return { avatar: v, avatarVer: null };
    return { avatar: null, avatarVer: null };
  };

  /** Pure: the value to store for a saveAvatar payload, or a VALIDATION error. Empty image = remove. */
  const validate = (payload) => {
    const image = payload && payload.image;
    if (image === '' || image === null) return NONE;
    if (typeof image !== 'string' || image.length > MAX_CHARS || !DATA_RE.test(image)) {
      Api.fail('VALIDATION', 'Immagine non valida o troppo grande');
    }
    return image;
  };

  const write = (user, value) => {
    const sheet = Sheets.sheet('Users');
    const c = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String).indexOf('avatarUrl');
    if (c < 0) Api.fail('INTERNAL', 'Colonna avatarUrl mancante in Users');
    sheet.getRange(user.row, c + 1).setNumberFormat('@').setValue(value);
    const summary = summarize(value, digest);
    Store.patchUser(user.userId, summary);
    return summary;
  };

  const withLock = (fn) => {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) Api.fail('BUSY', 'Server occupato, riprova');
    try { return fn(); } finally { lock.releaseLock(); }
  };

  /** saveAvatar: each player can change only their own picture (the user comes from the token). */
  const save = (user, payload) => {
    const value = validate(payload);
    return withLock(() => {
      const { avatar, avatarVer } = write(user, value);
      return { avatar, avatarVer, image: value === NONE ? null : value };
    });
  };

  /** getAvatars: { userId: dataUrl } for the active players with a picture chosen in the app. */
  const all = () => {
    const { rows, col } = Sheets.readRange('Users');
    const out = {};
    if (col.avatarUrl === undefined) return out;
    rows.forEach((r) => {
      const v = String(r[col.avatarUrl] || '').trim();
      const active = r[col.active] === true || String(r[col.active]).toUpperCase() === 'TRUE';
      if (active && r[col.userId] !== '' && DATA_RE.test(v)) out[String(r[col.userId])] = v;
    });
    return out;
  };

  return { summarize, validate, save, all, digest };
})();
