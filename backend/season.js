/**
 * Season change (STEPS "Cambio stagione"), started from the "Pronostici" menu of the spreadsheet.
 *
 *   close()  end of May: final sync, checks that every match is over, writes the season's predictions
 *            (as values) to "Archivio <season>" and the final tables to Storico, stops the sync trigger.
 *            The Storico rows are written last: they are the mark that the season is closed.
 *   start()  July, once football-data has the new calendar: only after close(). Loads the next season,
 *            empties the data of Matches and Predictions (formula columns stay), season + 1 in Config,
 *            then setup() (sync trigger back on). Users, pictures, Phases and the rest of Config stay.
 *
 * Both refuse, without touching the sheet, when a check fails, and are safe to run twice.
 * checkClose, checkStart, standingsRows and archiveRows are pure: they are tested outside Apps Script.
 */
const Season = (() => {
  const STORICO = 'Storico';
  const STORICO_HEADER = ['season', 'table', 'pos', 'nickname', 'points', 'exact', 'signs', 'perfect', 'closedAt'];
  const ARCHIVE_HEADER = ['matchday', 'kickoffUtc', 'homeTeam', 'awayTeam', 'homeGoals', 'awayGoals', 'status',
    'nickname', 'predHome', 'predAway', 'points'];
  const PREDICTION_INPUT = ['userId', 'matchId', 'predHome', 'predAway', 'createdAt', 'updatedAt'];
  const OVER = ['FINISHED', 'AWARDED', 'CANCELLED'];

  /** 2026 -> "2026/27". */
  const label = (season) => `${season}/${String(Number(season) + 1).slice(-2)}`;
  const archiveName = (season) => `Archivio ${label(season).replace('/', '-')}`;
  const blank = (v) => (v === null || v === undefined ? '' : v);

  /** Pure: seasons already in Storico. */
  const closedSeasons = (storicoRows) => new Set(storicoRows.map((r) => Number(r[0])).filter(Boolean));

  /** Pure: '' if the season can be closed, otherwise the reason. With allowOpen, matches still to play do not block. */
  const checkClose = (matches, season, closed, allowOpen = false) => {
    if (closed.has(Number(season))) return `La stagione ${label(season)} e gia chiusa: e nello Storico.`;
    if (!matches.length) return 'Nessuna partita nel foglio: niente da chiudere.';
    const open = matches.filter((m) => !OVER.includes(m.status));
    if (open.length && !allowOpen) {
      const some = open.slice(0, 3).map((m) => `${m.matchday}a ${m.homeTeam}-${m.awayTeam}`).join(', ');
      return `Mancano ancora ${open.length} partite (per esempio ${some}): chiudi la stagione dopo l'ultima giornata.`;
    }
    return '';
  };

  /** Pure: '' if the next season can start, otherwise the reason. `api` is FootballData.fetchSeason(season + 1). */
  const checkStart = (season, closed, api) => {
    const next = Number(season) + 1;
    if (!closed.has(Number(season))) return `Prima va chiusa la stagione ${label(season)} (menu Pronostici > Chiudi stagione).`;
    if (!api.ok && api.code === 404) return `Il calendario ${label(next)} non e ancora su football-data: riprova piu avanti (di solito esce tra fine giugno e luglio). Foglio non modificato.`;
    if (!api.ok) return `Errore API (${api.code}): ${api.error}. Foglio non modificato.`;
    if (!api.matches.length) return `Il calendario ${label(next)} e ancora vuoto: riprova piu avanti. Foglio non modificato.`;
    const wrong = api.matches.find((m) => m.season && m.season.startDate && Number(String(m.season.startDate).slice(0, 4)) !== next);
    if (wrong) return `football-data ha risposto con un'altra stagione (${wrong.season.startDate}). Foglio non modificato.`;
    return '';
  };

  /**
   * Pure: Storico rows from the leaderboard tables ({ name, rows: [{ pos, nickname, points, exact, signs, bonus }] }).
   * `played` (Set of nicknames): only players with at least one prediction in the season, positions renumbered.
   */
  const standingsRows = (tables, season, closedAt, played) => tables.flatMap((t) => t.rows
    .filter((r) => !played || played.has(r.nickname))
    .map((r, i) => [Number(season), t.name, played ? i + 1 : r.pos, r.nickname, r.points, r.exact, r.signs, r.bonus || 0, closedAt]));

  /** Pure: one archive row per prediction, with its match, ordered by matchday, kickoff and player. */
  const archiveRows = (matches, predictions, nicknames) => {
    const byId = new Map(matches.map((m) => [m.matchId, m]));
    return predictions
      .filter((p) => byId.has(p.matchId))
      .map((p) => {
        const m = byId.get(p.matchId);
        return [m.matchday, m.kickoffUtc, m.homeTeam, m.awayTeam, blank(m.homeGoals), blank(m.awayGoals), m.status,
          nicknames[p.userId] || p.userId, blank(p.predHome), blank(p.predAway), blank(p.points)];
      })
      .sort((a, b) => a[0] - b[0] || String(a[1]).localeCompare(String(b[1])) || String(a[2]).localeCompare(String(b[2]))
        || String(a[7]).localeCompare(String(b[7])));
  };

  /**
   * Pure: hall of fame from the Storico rows, newest season first. For each season the podium (first 3
   * with points) of every table and who made the most perfect matchdays (null if nobody).
   */
  const hall = (rows) => {
    const seasons = new Map();
    rows.filter((r) => Number(r[0])).forEach((r) => {
      const season = Number(r[0]);
      if (!seasons.has(season)) seasons.set(season, new Map());
      const tables = seasons.get(season);
      const name = String(r[1]);
      if (!tables.has(name)) tables.set(name, []);
      tables.get(name).push({ pos: Number(r[2]), nickname: String(r[3]), points: Number(r[4]) || 0, exact: Number(r[5]) || 0, perfect: Number(r[7]) || 0 });
    });
    return [...seasons.entries()].sort((a, b) => b[0] - a[0]).map(([season, tables]) => {
      const general = tables.get('Generale') || [...tables.values()][0] || [];
      const top = Math.max(0, ...general.map((r) => r.perfect));
      return {
        season,
        label: label(season),
        tables: [...tables.entries()].map(([name, list]) => ({
          name,
          podium: list.filter((r) => r.points > 0).sort((a, b) => a.pos - b.pos).slice(0, 3).map(({ pos, nickname, points }) => ({ pos, nickname, points })),
        })),
        perfect: top ? { count: top, nicknames: general.filter((r) => r.perfect === top).map((r) => r.nickname) } : null,
      };
    });
  };

  const readStorico = () => {
    const s = SpreadsheetApp.getActive().getSheetByName(STORICO);
    if (!s || s.getLastRow() < 2) return [];
    return s.getRange(2, 1, s.getLastRow() - 1, STORICO_HEADER.length).getValues();
  };

  /** Creates (or empties) a sheet and writes header + rows as values. */
  const writeTable = (name, header, rows, append) => {
    const ss = SpreadsheetApp.getActive();
    let s = ss.getSheetByName(name);
    if (!s) {
      s = ss.insertSheet(name);
      s.getRange(1, 1, 1, header.length).setValues([header]);
      s.setFrozenRows(1);
    } else if (!append && s.getLastRow() > 1) {
      s.getRange(2, 1, s.getLastRow() - 1, Math.max(s.getLastColumn(), header.length)).clearContent();
    }
    const first = append ? Math.max(s.getLastRow(), 1) + 1 : 2;
    if (rows.length) s.getRange(first, 1, rows.length, header.length).setValues(rows);
    return s;
  };

  const withLock = (fn) => {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) return { ok: false, message: 'Il foglio e occupato (aggiornamento in corso): riprova tra un minuto.' };
    try { return fn(); } finally { lock.releaseLock(); }
  };

  const refuse = (message, source) => {
    Sheets.log('WARN', source, message);
    return { ok: false, message };
  };

  /**
   * allowOpen: close even with matches still to play (a postponed match never played; asked again in the menu).
   * skipSync: no final sync (only for trying the season change on a copy of the sheet).
   * A refusal because of matches still to play comes back with open: true.
   */
  const close = ({ allowOpen = false, skipSync = false } = {}) => {
    const season = Number(Sheets.config().season);
    if (closedSeasons(readStorico()).has(season)) return refuse(checkClose([], season, new Set([season])), 'chiusura');
    if (!skipSync) {
      const synced = Sync.run({ source: 'chiusura stagione' }); // last results first (takes the lock itself)
      if (/^(Errore API|Risposta API vecchia)/.test(synced)) return refuse(`${synced} Stagione non chiusa: riprova piu tardi.`, 'chiusura');
    }

    return withLock(() => {
      Store.invalidate();
      const snap = Store.get();
      const reason = checkClose(snap.matches, season, closedSeasons(readStorico()), allowOpen);
      if (reason) return { ...refuse(`${reason} Foglio non modificato.`, 'chiusura'), open: reason.startsWith('Mancano') };
      const closedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const nicknames = Object.fromEntries(snap.users.map((u) => [u.userId, u.nickname]));
      const played = new Set(snap.predictions.filter((p) => p.predHome !== null).map((p) => nicknames[p.userId]));
      const standings = standingsRows(snap.leaderboard, season, closedAt, played); // who never played is left out
      if (!standings.length) return refuse('Classifica vuota: stagione non chiusa.', 'chiusura');
      const archive = archiveRows(snap.matches, snap.predictions, nicknames);

      writeTable(archiveName(season), ARCHIVE_HEADER, archive, false);
      writeTable(STORICO, STORICO_HEADER, standings, true); // last: from here on the season is closed
      SpreadsheetApp.flush();
      const removed = Setup.removeTriggers();
      Store.invalidate();

      const general = snap.leaderboard.find((t) => t.name === 'Generale') || snap.leaderboard[0];
      const winner = general && general.rows[0];
      const message = [
        `Stagione ${label(season)} chiusa.`,
        winner ? `Vince ${winner.nickname} con ${winner.points} punti.` : '',
        `Storico: ${standings.length} righe (${snap.leaderboard.map((t) => t.name).join(', ')}).`,
        `${archiveName(season)}: ${archive.length} pronostici salvati.`,
        `Aggiornamento automatico fermo (${removed} trigger rimosso/i). Quando esce il nuovo calendario: Pronostici > Nuova stagione.`,
      ].filter(Boolean).join('\n');
      Sheets.log('INFO', 'chiusura', message);
      return { ok: true, message };
    });
  };

  const start = () => {
    const cfg = Sheets.config();
    const season = Number(cfg.season);
    const next = season + 1;
    const closed = closedSeasons(readStorico());
    if (!closed.has(season)) return refuse(checkStart(season, closed, { ok: true, matches: [] }), 'nuova stagione');
    const api = FootballData.fetchSeason(cfg.competition, next);
    const reason = checkStart(season, closed, api);
    if (reason) return refuse(reason, 'nuova stagione');

    return withLock(() => {
      Setup.removeTriggers();
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const plan = Sync.plan([], api.matches, next, nowIso);

      // Predictions: only the input columns are emptied, the point formulas stay.
      const pred = Sheets.readRange('Predictions');
      const predRows = pred.sheet.getLastRow() - 1;
      if (predRows > 0) PREDICTION_INPUT.forEach((h) => { if (pred.col[h] !== undefined) pred.sheet.getRange(2, pred.col[h] + 1, predRows, 1).clearContent(); });

      // Matches: data columns replaced by the new calendar, the phase formula is kept and extended.
      const matches = Sheets.readRange('Matches');
      const width = Sync.DATA_COLUMNS.length;
      const s = matches.sheet;
      const phaseCol = matches.col.phase;
      const phaseFormula = phaseCol === undefined ? '' : s.getRange(2, phaseCol + 1).getFormulaR1C1();
      if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, width).clearContent();
      const n = plan.rows.length;
      s.getRange(2, matches.col.kickoffUtc + 1, n, 1).setNumberFormat('@');
      s.getRange(2, matches.col.updatedAt + 1, n, 1).setNumberFormat('@');
      s.getRange(2, 1, n, width).setValues(plan.rows);
      if (phaseFormula) s.getRange(2, phaseCol + 1, n, 1).setFormulaR1C1(phaseFormula);

      // Config: season + 1.
      const conf = Sheets.readRange('Config');
      const at = conf.rows.findIndex((r) => String(r[conf.col.key]) === 'season');
      conf.sheet.getRange(at + 2, conf.col.value + 1).setValue(next);

      SpreadsheetApp.flush();
      PropertiesService.getScriptProperties().setProperty('LAST_SYNC', nowIso);
      Store.invalidate();
      const setup = Setup.run(); // checks the sheet and turns the sync trigger back on
      const message = [
        `Stagione ${label(next)} pronta: ${n} partite caricate, pronostici azzerati.`,
        'Giocatori, foto e regole non sono cambiati; lo Storico resta.',
        setup.includes('ERRORE') ? `ATTENZIONE, setup: ${setup}` : 'Aggiornamento automatico riattivato.',
      ].join('\n');
      Sheets.log('INFO', 'nuova stagione', message);
      return { ok: true, message };
    });
  };

  return { label, archiveName, closedSeasons, checkClose, checkStart, standingsRows, archiveRows, hall, readStorico, close, start, STORICO_HEADER };
})();
