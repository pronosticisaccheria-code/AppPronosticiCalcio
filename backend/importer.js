/**
 * One-off replacement of the Predictions data with the rows of an "Import" sheet
 * (columns userId, matchday, homeTeam, awayTeam, predHome, predAway), made from the old-format Excel.
 *   importPreview()  writes nothing: logs what would change and any row it cannot match
 *   importNow()      replaces the input columns of Predictions (formula columns untouched), then drops the API cache
 * Matches are found by matchday + team names as written in the Matches sheet; users by userId or nickname.
 * `plan` is pure so it can be tested outside Apps Script.
 */
const Importer = (() => {
  const SHEET = 'Import';
  const COLUMNS = ['userId', 'matchday', 'homeTeam', 'awayTeam', 'predHome', 'predAway'];
  const INPUT_COLUMNS = ['userId', 'matchId', 'predHome', 'predAway', 'createdAt', 'updatedAt'];
  const MAX_GOALS = 20;

  const low = (v) => String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  const isGoals = (v) => v !== '' && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= MAX_GOALS;

  /**
   * Pure.
   * @param {Object[]} rows     Import rows as objects (COLUMNS)
   * @param {Object[]} users    { userId, nickname }
   * @param {Object[]} matches  { matchId, matchday, homeTeam, awayTeam }
   * @param {Object[]} current  current predictions { userId, matchId, predHome, predAway, createdAt }
   * @return {{ list: Object[], errors: string[], same: number, changed: Object[], added: number, removed: Object[] }}
   */
  const plan = (rows, users, matches, current) => {
    const userOf = new Map();
    users.forEach((u) => { userOf.set(low(u.userId), String(u.userId)); userOf.set(low(u.nickname), String(u.userId)); });
    const matchOf = new Map(matches.map((m) => [`${Number(m.matchday)}|${low(m.homeTeam)}|${low(m.awayTeam)}`, m]));
    const label = new Map(matches.map((m) => [Number(m.matchId), `${m.matchday}ª ${m.homeTeam}-${m.awayTeam}`]));
    const errors = [];
    const list = [];
    const seen = new Set();
    rows.forEach((r, i) => {
      const where = `riga ${i + 2}`;
      if (COLUMNS.every((c) => low(r[c]) === '')) return;
      const userId = userOf.get(low(r.userId));
      const m = matchOf.get(`${Number(r.matchday)}|${low(r.homeTeam)}|${low(r.awayTeam)}`);
      if (!userId) { errors.push(`${where}: giocatore sconosciuto "${r.userId}"`); return; }
      if (!m) { errors.push(`${where}: partita non trovata "${r.matchday}ª ${r.homeTeam}-${r.awayTeam}"`); return; }
      if (!isGoals(r.predHome) || !isGoals(r.predAway)) { errors.push(`${where}: gol non validi "${r.predHome}-${r.predAway}"`); return; }
      const key = `${userId}|${m.matchId}`;
      if (seen.has(key)) { errors.push(`${where}: pronostico doppio di ${userId} per ${label.get(Number(m.matchId))}`); return; }
      seen.add(key);
      list.push({ userId, matchId: Number(m.matchId), predHome: Number(r.predHome), predAway: Number(r.predAway) });
    });

    const now = new Map(current.map((p) => [`${p.userId}|${p.matchId}`, p]));
    let same = 0;
    let added = 0;
    const changed = [];
    list.forEach((p) => {
      const old = now.get(`${p.userId}|${p.matchId}`);
      if (!old) { added += 1; return; }
      p.createdAt = old.createdAt;
      if (Number(old.predHome) === p.predHome && Number(old.predAway) === p.predAway && old.predHome !== '' && old.predHome !== null) same += 1;
      else changed.push({ userId: p.userId, match: label.get(p.matchId) || p.matchId, before: `${old.predHome}-${old.predAway}`, after: `${p.predHome}-${p.predAway}` });
    });
    const removed = current.filter((p) => !seen.has(`${p.userId}|${p.matchId}`))
      .map((p) => ({ userId: p.userId, match: label.get(Number(p.matchId)) || p.matchId, before: `${p.predHome}-${p.predAway}` }));
    return { list, errors, same, changed, added, removed };
  };

  const summary = (pl) => {
    const lines = [
      `Righe valide nel foglio Import: ${pl.list.length}`,
      `Uguali a ora: ${pl.same} · modificate: ${pl.changed.length} · nuove: ${pl.added} · tolte: ${pl.removed.length}`,
    ];
    if (pl.errors.length) lines.push(`ERRORI (${pl.errors.length}), l'importazione non si puo fare:`, ...pl.errors.slice(0, 30));
    const byUser = (items) => Object.entries(items.reduce((acc, x) => ({ ...acc, [x.userId]: (acc[x.userId] || 0) + 1 }), {}))
      .map(([u, n]) => `${u} ${n}`).join(', ');
    if (pl.changed.length) lines.push(`Modificate per giocatore: ${byUser(pl.changed)}`, ...pl.changed.slice(0, 40).map((c) => `  ${c.userId} ${c.match}: ${c.before} -> ${c.after}`));
    if (pl.changed.length > 40) lines.push(`  ... e altre ${pl.changed.length - 40}`);
    if (pl.removed.length) lines.push(`Tolte per giocatore: ${byUser(pl.removed)}`, ...pl.removed.slice(0, 20).map((c) => `  ${c.userId} ${c.match}: ${c.before}`));
    if (pl.removed.length > 20) lines.push(`  ... e altre ${pl.removed.length - 20}`);
    return lines.join('\n');
  };

  const load = () => {
    const ss = SpreadsheetApp.getActive();
    if (!ss.getSheetByName(SHEET)) throw new Error(`Scheda "${SHEET}" mancante: importare il file Import.csv (File > Importa > Inserisci nuovi fogli)`);
    const { header, rows } = Sheets.readRange(SHEET);
    const absent = COLUMNS.filter((c) => !header.includes(c));
    if (absent.length) throw new Error(`Scheda ${SHEET}: colonne mancanti ${absent.join(', ')}`);
    const imp = rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
    const users = Sheets.readObjects('Users');
    const pred = Sheets.readRange('Predictions');
    const c = pred.col;
    const missing = INPUT_COLUMNS.filter((n) => c[n] === undefined);
    if (missing.length) throw new Error(`Predictions: colonne mancanti ${missing.join(', ')}`);
    const current = pred.rows.filter((r) => r[c.userId] !== '' || r[c.matchId] !== '')
      .map((r) => ({ userId: String(r[c.userId]), matchId: Number(r[c.matchId]), predHome: r[c.predHome], predAway: r[c.predAway], createdAt: r[c.createdAt] }));
    return { pl: plan(imp, users, Matches.load(), current), pred };
  };

  const preview = () => summary(load().pl);

  const run = () => {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const { pl, pred } = load();
      if (pl.errors.length) return `${summary(pl)}\nNessuna modifica fatta.`;
      const sheet = pred.sheet;
      const c = pred.col;
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const oldRows = pred.rows.length;
      const total = Math.max(oldRows, pl.list.length);
      // Input columns are written one by one (they may not be adjacent); formula columns are never touched.
      INPUT_COLUMNS.forEach((name) => {
        const values = Array.from({ length: total }, (_, i) => {
          const p = pl.list[i];
          if (!p) return [''];
          if (name === 'createdAt') return [p.createdAt || nowIso];
          if (name === 'updatedAt') return [nowIso];
          return [p[name]];
        });
        if (total > 0) sheet.getRange(2, c[name] + 1, total, 1).setValues(values);
      });
      SpreadsheetApp.flush();
      Store.invalidate();
      const text = `${summary(pl)}\nIMPORTAZIONE FATTA: ${pl.list.length} pronostici scritti in Predictions.`;
      Sheets.log('INFO', 'import', text.split('\n').slice(0, 2).join(' | '));
      return text;
    } finally {
      lock.releaseLock();
    }
  };

  return { plan, preview, run };
})();

function importPreview() {
  Logger.log(Importer.preview());
}

function importNow() {
  Logger.log(Importer.run());
}
