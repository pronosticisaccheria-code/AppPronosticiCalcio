/**
 * Match synchronisation football-data.org -> Matches sheet (STEPS 1.5, THINKING D-15, D-16, Q-09).
 *
 * - One API call for the whole season, then a single bulk write of the data columns only
 *   (matchId..updatedAt); the formula column `phase` and Predictions formulas are never touched.
 * - Goals are written only when the match is over (FINISHED/AWARDED) and never when manualOverride is TRUE.
 *   For any other status the goals are cleared, so a CANCELLED match scores 0 for everybody.
 * - Stale responses: football-data sometimes serves an old copy of the season for a while, alternating with
 *   the fresh one (seen 2026-12-20: finished matches back to TIMED). If the response brings back even one
 *   FINISHED/AWARDED match with goals to a not-over status (SCHEDULED, TIMED, IN_PLAY, PAUSED), `plan` keeps
 *   that row and lists it in `held`, and `run` discards the whole response (nothing written, WARN in the Log):
 *   the next run uses a fresh copy.
 * - First run: provisional matchIds (matchday*100+n) are matched by (matchday, home, away) and replaced by
 *   the API ids, in Matches and in Predictions.matchId.
 * - On API errors nothing is written except a Log row.
 *
 * `plan` and `shouldFetch` are pure (no Apps Script services) so they can be tested outside Apps Script.
 */
const Sync = (() => {
  const TEAM_ALIASES = { 'Venezia FC': 'Venezia', 'Como 1907': 'Como' };
  const DATA_COLUMNS = ['matchId', 'season', 'matchday', 'kickoffUtc', 'status', 'homeTeam', 'awayTeam',
    'homeCrest', 'awayCrest', 'homeGoals', 'awayGoals', 'manualOverride', 'updatedAt'];
  const FINAL_STATUSES = ['FINISHED', 'AWARDED', 'CANCELLED', 'POSTPONED'];
  const SCORED_STATUSES = ['FINISHED', 'AWARDED'];
  const NOT_OVER_STATUSES = ['SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED'];
  const LIVE_WINDOW_HOURS = 24; // keep polling a started match until it is final, at most this long
  const NIGHTLY_HOUR = 4; // Europe/Rome: one full refresh per day after this hour

  const teamName = (team) => TEAM_ALIASES[team.shortName] || team.shortName || team.name;
  const keyOf = (matchday, home, away) => `${matchday}|${home}|${away}`;
  const isoSeconds = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const isTrue = (v) => v === true || String(v).toUpperCase() === 'TRUE';
  const goalsOrEmpty = (v) => (v === null || v === undefined || v === '' ? '' : Number(v));

  /** Normalises a sheet cell for comparison (Dates become ISO strings, numeric strings become numbers). */
  const norm = (v) => {
    if (v instanceof Date) return isoSeconds(v);
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
    return v;
  };

  /**
   * Computes the new content of the Matches data columns.
   * @param {Array[]} rows  current data rows (without header), DATA_COLUMNS order
   * @param {Object[]} apiMatches  `matches` from the API
   * @param {number} season
   * @param {string} nowIso
   * @return {{rows: Array[], remap: Object, changes: Object[], appended: number, missing: string[]}}
   */
  const plan = (rows, apiMatches, season, nowIso) => {
    const C = Object.fromEntries(DATA_COLUMNS.map((h, i) => [h, i]));
    const byId = new Map(apiMatches.map((m) => [Number(m.id), m]));
    const byKey = new Map();
    const dupKeys = new Set();
    apiMatches.forEach((m) => {
      const k = keyOf(m.matchday, teamName(m.homeTeam), teamName(m.awayTeam));
      if (byKey.has(k)) dupKeys.add(k);
      byKey.set(k, m);
    });
    dupKeys.forEach((k) => byKey.delete(k));

    const used = new Set();
    const remap = {};
    const changes = [];
    const missing = [];
    const held = [];
    const out = rows.map((row) => row.slice(0, DATA_COLUMNS.length));

    out.forEach((row, i) => {
      if (row[C.matchId] === '' || row[C.matchId] === null) return;
      const oldId = Number(row[C.matchId]);
      let api = byId.get(oldId);
      if (!api) api = byKey.get(keyOf(norm(row[C.matchday]), row[C.homeTeam], row[C.awayTeam]));
      if (!api || used.has(Number(api.id))) {
        missing.push(`${row[C.matchday]} ${row[C.homeTeam]}-${row[C.awayTeam]} (id ${oldId})`);
        return;
      }
      used.add(Number(api.id));

      const override = isTrue(row[C.manualOverride]);
      const scored = SCORED_STATUSES.includes(api.status) && api.score && api.score.fullTime
        && api.score.fullTime.home !== null && api.score.fullTime.home !== undefined;
      const target = {
        matchId: Number(api.id),
        season: Number(season),
        matchday: Number(api.matchday),
        kickoffUtc: isoSeconds(api.utcDate),
        status: api.status,
        homeCrest: api.homeTeam.crest || '',
        awayCrest: api.awayTeam.crest || '',
      };
      if (!override) {
        target.homeGoals = scored ? Number(api.score.fullTime.home) : '';
        target.awayGoals = scored ? Number(api.score.fullTime.away) : '';
      }

      const label = `${target.matchday} ${row[C.homeTeam]}-${row[C.awayTeam]}`;
      const hadResult = SCORED_STATUSES.includes(row[C.status])
        && norm(row[C.homeGoals]) !== '' && norm(row[C.awayGoals]) !== '';
      if (hadResult && NOT_OVER_STATUSES.includes(api.status)) {
        held.push(`${label} (${row[C.status]} ${norm(row[C.homeGoals])}-${norm(row[C.awayGoals])}, API: ${api.status})`);
        delete target.status;
        delete target.homeGoals;
        delete target.awayGoals;
      }
      const diffs = [];
      Object.keys(target).forEach((field) => {
        const before = norm(row[C[field]]);
        if (before !== target[field]) {
          diffs.push({ field, before, after: target[field] });
          row[C[field]] = target[field];
        }
      });
      if (oldId !== target.matchId) remap[oldId] = target.matchId;
      if (diffs.length) {
        row[C.updatedAt] = nowIso;
        changes.push({ rowIndex: i, label, diffs });
      }
    });

    let appended = 0;
    apiMatches.forEach((m) => {
      if (used.has(Number(m.id))) return;
      const scored = SCORED_STATUSES.includes(m.status) && m.score && m.score.fullTime && m.score.fullTime.home !== null;
      const row = [Number(m.id), Number(season), Number(m.matchday), isoSeconds(m.utcDate), m.status,
        teamName(m.homeTeam), teamName(m.awayTeam), m.homeTeam.crest || '', m.awayTeam.crest || '',
        scored ? Number(m.score.fullTime.home) : '', scored ? Number(m.score.fullTime.away) : '', false, nowIso];
      out.push(row);
      changes.push({ rowIndex: out.length - 1, label: `${m.matchday} ${row[5]}-${row[6]}`, diffs: [{ field: 'nuova', before: '', after: m.status }] });
      appended += 1;
    });

    return { rows: out, remap, changes, appended, missing, held };
  };

  /**
   * Decides whether a trigger run should call the API (no API call here).
   * True if a match has started in the last LIVE_WINDOW_HOURS and is not final yet,
   * or if no sync happened yet today after NIGHTLY_HOUR (Europe/Rome).
   */
  const shouldFetch = (rows, nowMs, lastSyncIso, romeToday, romeHour, romeDayOfLastSync) => {
    const C = Object.fromEntries(DATA_COLUMNS.map((h, i) => [h, i]));
    if (!lastSyncIso) return { fetch: true, reason: 'prima sincronizzazione' };
    const live = rows.find((r) => {
      const k = norm(r[C.kickoffUtc]);
      if (!k || FINAL_STATUSES.includes(r[C.status])) return false;
      const t = Date.parse(k);
      return t <= nowMs && nowMs - t <= LIVE_WINDOW_HOURS * 3600 * 1000;
    });
    if (live) return { fetch: true, reason: `partita in corso o da chiudere: ${live[C.homeTeam]}-${live[C.awayTeam]}` };
    if (romeHour >= NIGHTLY_HOUR && romeDayOfLastSync !== romeToday) return { fetch: true, reason: 'aggiornamento giornaliero' };
    return { fetch: false, reason: 'nessuna partita in corso' };
  };

  const summarize = (result, apiCount, dryRun) => {
    const counts = {};
    result.changes.forEach((c) => c.diffs.forEach((d) => { counts[d.field] = (counts[d.field] || 0) + 1; }));
    const lines = [
      `${dryRun ? 'SIMULAZIONE (foglio non modificato)' : 'Sincronizzazione'}: ${apiCount} partite dall'API, ${result.changes.length} righe da aggiornare.`,
      `Campi cambiati: ${Object.keys(counts).length ? Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(', ') : 'nessuno'}.`,
    ];
    const remapCount = Object.keys(result.remap).length;
    if (remapCount) lines.push(`matchId provvisori sostituiti con gli ID API: ${remapCount} (pronostici collegati: ${result.predictionsRemapped}).`);
    if (result.appended) lines.push(`Partite nuove aggiunte: ${result.appended}.`);
    if (result.held && result.held.length) lines.push(`ATTENZIONE: l'API riporta indietro ${result.held.length} partite gia finite (dati vecchi?), risultato lasciato com'era: ${result.held.slice(0, 10).join('; ')}`);
    if (result.missing.length) lines.push(`ATTENZIONE: ${result.missing.length} righe del foglio non trovate nell'API (lasciate intatte): ${result.missing.slice(0, 10).join('; ')}`);
    const notable = result.changes.filter((c) => c.diffs.some((d) => ['homeGoals', 'awayGoals', 'status', 'nuova'].includes(d.field)));
    notable.slice(0, 40).forEach((c) => {
      lines.push(`  ${c.label}: ${c.diffs.filter((d) => d.field !== 'homeCrest' && d.field !== 'awayCrest')
        .map((d) => `${d.field} ${d.before === '' ? '(vuoto)' : d.before} -> ${d.after === '' ? '(vuoto)' : d.after}`).join(', ')}`);
    });
    if (notable.length > 40) lines.push(`  ... altre ${notable.length - 40} righe con risultato o stato cambiati`);
    return lines.join('\n');
  };

  /** Remaps Predictions.matchId in memory; returns { values, count }. */
  const remapPredictions = (values, remap) => {
    let count = 0;
    const out = values.map(([id]) => {
      if (id !== '' && remap[Number(id)] !== undefined) { count += 1; return [remap[Number(id)]]; }
      return [id];
    });
    return { values: out, count };
  };

  /** Full sync. With dryRun the spreadsheet (Log included) is not modified. Returns a text report. */
  const run = ({ dryRun = false, source = 'sync' } = {}) => {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) {
      if (!dryRun) Sheets.log('WARN', source, 'Sincronizzazione gia in corso, salto questo giro');
      return 'Sincronizzazione gia in corso';
    }
    try {
      const cfg = Sheets.config();
      const api = FootballData.fetchSeason(cfg.competition, cfg.season);
      if (!api.ok) {
        const msg = `Errore API (${api.code}): ${api.error}. Foglio non modificato.`;
        if (!dryRun) Sheets.log(api.code === 429 ? 'WARN' : 'ERROR', source, msg);
        return msg;
      }

      const matches = Sheets.readRange('Matches');
      const missingCols = DATA_COLUMNS.filter((h, i) => matches.header[i] !== h);
      if (missingCols.length) throw new Error(`Matches: colonne attese ${DATA_COLUMNS.join(',')} nelle prime 13 posizioni`);
      const dataRows = matches.rows.filter((r) => r[0] !== '').map((r) => r.slice(0, DATA_COLUMNS.length));
      const nowIso = isoSeconds(new Date());
      const result = plan(dataRows, api.matches, cfg.season, nowIso);

      const pred = Sheets.readRange('Predictions');
      const predCol = pred.col.matchId;
      if (predCol === undefined) throw new Error('Predictions: colonna matchId mancante');
      const predValues = pred.rows.map((r) => [r[predCol]]);
      const predRemap = remapPredictions(predValues, result.remap);
      result.predictionsRemapped = predRemap.count;

      if (result.held.length) {
        const msg = `Risposta API vecchia, ignorata (foglio non modificato): riporta indietro ${result.held.length} partite gia finite, `
          + `per esempio ${result.held.slice(0, 3).join('; ')}. Riprovo al prossimo giro.`;
        if (!dryRun) Sheets.log('WARN', source, msg);
        return msg;
      }

      const report = summarize(result, api.matches.length, dryRun);
      if (dryRun || (!result.changes.length && !predRemap.count)) {
        if (!dryRun) PropertiesService.getScriptProperties().setProperty('LAST_SYNC', nowIso);
        return report;
      }

      const s = matches.sheet;
      const n = result.rows.length;
      s.getRange(2, matches.col.kickoffUtc + 1, n, 1).setNumberFormat('@');
      s.getRange(2, matches.col.updatedAt + 1, n, 1).setNumberFormat('@');
      s.getRange(2, 1, n, DATA_COLUMNS.length).setValues(result.rows);
      if (result.appended && matches.col.phase !== undefined) {
        const formula = s.getRange(2, matches.col.phase + 1).getFormulaR1C1();
        if (formula) s.getRange(n - result.appended + 2, matches.col.phase + 1, result.appended, 1).setFormulaR1C1(formula);
      }
      if (predRemap.count) pred.sheet.getRange(2, predCol + 1, predRemap.values.length, 1).setValues(predRemap.values);
      SpreadsheetApp.flush();
      Store.invalidate(); // results changed: points and leaderboards must be re-read

      PropertiesService.getScriptProperties().setProperty('LAST_SYNC', nowIso);
      Sheets.log(result.missing.length ? 'WARN' : 'INFO', source, report);
      return report;
    } finally {
      lock.releaseLock();
    }
  };

  /** Trigger entry point: calls the API only when useful (see shouldFetch). */
  const tick = () => {
    const props = PropertiesService.getScriptProperties();
    const last = props.getProperty('LAST_SYNC');
    const tz = 'Europe/Rome';
    const now = new Date();
    const matches = Sheets.readRange('Matches', DATA_COLUMNS.length);
    const decision = shouldFetch(
      matches.rows.filter((r) => r[0] !== ''),
      now.getTime(),
      last,
      Utilities.formatDate(now, tz, 'yyyy-MM-dd'),
      Number(Utilities.formatDate(now, tz, 'H')),
      last ? Utilities.formatDate(new Date(last), tz, 'yyyy-MM-dd') : '',
    );
    if (!decision.fetch) return decision.reason;
    return run({ source: `trigger: ${decision.reason}` });
  };

  return { plan, shouldFetch, remapPredictions, summarize, run, tick, DATA_COLUMNS };
})();
