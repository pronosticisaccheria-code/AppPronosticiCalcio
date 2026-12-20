/**
 * Snapshot of the data the API reads (Config, Phases, Users, Matches, Predictions with points, Leaderboard),
 * kept in CacheService so requests do not read the spreadsheet (THINKING D-20).
 *
 * Freshness:
 * - savePrediction patches the snapshot in place (under the script lock);
 * - sync writes, setup and manual edits of the sheet (onEdit) invalidate it;
 * - in any case it expires after TTL_SECONDS.
 * A generation counter stops a rebuild that started before a write from storing stale data.
 */
const Store = (() => {
  const PREFIX = 'snap1_';
  const TTL_SECONDS = 1800;
  const CHUNK_CHARS = 90000; // CacheService values are limited to 100 KB
  const GEN_KEY = `${PREFIX}gen`;
  const META_KEY = `${PREFIX}meta`;

  const cache = () => CacheService.getScriptCache();
  const generation = () => cache().get(GEN_KEY) || '0';
  const bumpGeneration = () => cache().put(GEN_KEY, String(Date.now()) + Math.random().toString(36).slice(2, 6), 21600);

  /** Pure: splits a string into chunks for CacheService. */
  const split = (text, size) => {
    const chunks = [];
    for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
    return chunks.length ? chunks : [''];
  };

  // Predictions are stored as compact arrays to keep the snapshot small.
  const packPrediction = (p) => [p.userId, p.matchId, p.predHome, p.predAway, p.points, p.row];
  const unpackPrediction = (a) => ({ userId: a[0], matchId: a[1], predHome: a[2], predAway: a[3], points: a[4], row: a[5] });

  const write = (snapshot) => {
    const text = JSON.stringify({ ...snapshot, predictions: snapshot.predictions.map(packPrediction) });
    const chunks = split(text, CHUNK_CHARS);
    const values = { [META_KEY]: String(chunks.length) };
    chunks.forEach((c, i) => { values[`${PREFIX}c${i}`] = c; });
    cache().putAll(values, TTL_SECONDS);
  };

  const readCached = () => {
    const count = Number(cache().get(META_KEY));
    if (!count) return null;
    const keys = Array.from({ length: count }, (_, i) => `${PREFIX}c${i}`);
    const values = cache().getAll(keys);
    if (keys.some((k) => values[k] === undefined || values[k] === null)) return null;
    const snapshot = JSON.parse(keys.map((k) => values[k]).join(''));
    snapshot.predictions = snapshot.predictions.map(unpackPrediction);
    return snapshot;
  };

  const usersFromSheet = () => {
    const { rows, col: c } = Sheets.readRange('Users');
    return {
      lastLoginCol: c.lastLoginAt === undefined ? 0 : c.lastLoginAt + 1,
      list: rows
        .map((r, i) => ({ r, row: i + 2 }))
        .filter(({ r }) => r[c.userId] !== '')
        .map(({ r, row }) => ({
          row,
          userId: String(r[c.userId]),
          nickname: String(r[c.nickname] || r[c.userId]),
          email: String(r[c.email] || '').trim().toLowerCase(),
          role: String(r[c.role] || 'player').toLowerCase(),
          active: r[c.active] === true || String(r[c.active]).toUpperCase() === 'TRUE',
          ...Avatars.summarize(c.avatarUrl === undefined ? '' : r[c.avatarUrl], Avatars.digest),
        })),
    };
  };

  const build = () => {
    const startGeneration = generation();
    const users = usersFromSheet();
    const predictions = Predictions.loadAll();
    const snapshot = {
      builtAt: new Date().toISOString(),
      config: Sheets.config(),
      phases: Matches.phases(),
      users: users.list,
      usersLastLoginCol: users.lastLoginCol,
      matches: Matches.load(),
      predictions: predictions.list,
      nextFreeRow: predictions.nextFreeRow,
      leaderboard: Leaderboard.parse(Sheets.sheet('Leaderboard').getDataRange().getValues(), null).tables,
      storico: Season.readStorico().map((r) => r.slice(0, 8)), // closed seasons (Albo d'oro)
    };
    if (generation() === startGeneration) write(snapshot);
    return snapshot;
  };

  /** The current snapshot, from the cache or rebuilt from the sheet. */
  const get = () => readCached() || build();

  const invalidate = () => {
    cache().remove(META_KEY);
    bumpGeneration();
  };

  /** Inserts or updates one prediction in the cached snapshot (and the next free row). Call while holding the script lock. */
  const patchPrediction = (prediction, nextFreeRow) => {
    const snapshot = readCached();
    if (!snapshot) { invalidate(); return; }
    const i = snapshot.predictions.findIndex((p) => p.userId === prediction.userId && p.matchId === prediction.matchId);
    if (i >= 0) snapshot.predictions[i] = { ...snapshot.predictions[i], ...prediction };
    else snapshot.predictions.push({ points: null, ...prediction });
    if (nextFreeRow) snapshot.nextFreeRow = nextFreeRow;
    write(snapshot);
    bumpGeneration();
  };

  /** Updates fields of one user in the cached snapshot (avatar). Call while holding the script lock. */
  const patchUser = (userId, fields) => {
    const snapshot = readCached();
    if (!snapshot) { invalidate(); return; }
    const user = snapshot.users.find((u) => u.userId === userId);
    if (!user) { invalidate(); return; }
    Object.assign(user, fields);
    write(snapshot);
    bumpGeneration();
  };

  return { get, invalidate, patchPrediction, patchUser, split };
})();
