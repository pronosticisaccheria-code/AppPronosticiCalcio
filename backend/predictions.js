/**
 * Predictions: reading (points come from the sheet formulas, THINKING D-18) and saving with the kickoff lock.
 */
const Predictions = (() => {
  const INPUT_COLUMNS = ['userId', 'matchId', 'predHome', 'predAway', 'createdAt', 'updatedAt'];
  const MAX_GOALS = 20;

  // Empty cells and formula errors (e.g. "#ERROR!") become null.
  const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

  const isEmpty = (r, c) => r[c.userId] === '' && r[c.matchId] === '';

  /** All predictions plus nextFreeRow, the first row without userId/matchId (where the next new one goes). */
  const loadAll = () => {
    const { rows, col: c } = Sheets.readRange('Predictions');
    const free = rows.findIndex((r) => isEmpty(r, c));
    const list = rows
      .map((r, i) => ({ r, row: i + 2 }))
      .filter(({ r }) => !isEmpty(r, c))
      .map(({ r, row }) => ({
        row,
        userId: String(r[c.userId]),
        matchId: Number(r[c.matchId]),
        predHome: num(r[c.predHome]),
        predAway: num(r[c.predAway]),
        pointsSign: num(r[c.pointsSign]),
        pointsExact: num(r[c.pointsExact]),
        points: num(r[c.points]),
      }));
    return { list, nextFreeRow: free >= 0 ? free + 2 : rows.length + 2 };
  };

  const load = () => loadAll().list;

  const isGoals = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_GOALS;

  /** Pure payload check: returns an error message or ''. */
  const validate = (payload) => {
    if (!Number.isInteger(payload.matchId) || payload.matchId <= 0) return 'matchId non valido';
    if (!isGoals(payload.predHome) || !isGoals(payload.predAway)) return `I gol devono essere numeri interi da 0 a ${MAX_GOALS}`;
    return '';
  };

  /** Pure: does a row read from the sheet hold this user's prediction for this match (or nothing)? */
  const rowIs = (r, userId, matchId) => String(r[0]) === userId && Number(r[1]) === matchId;
  const rowEmpty = (r) => r[0] === '' && r[1] === '';

  /** Slow path: reads the whole input area to find the row (used only if the cached row numbers are stale). */
  const findRow = (sheet, userId, matchId) => {
    const lastRow = Math.max(sheet.getLastRow(), 2);
    const rows = sheet.getRange(2, 1, lastRow - 1, INPUT_COLUMNS.length).getValues();
    let index = rows.findIndex((r) => rowIs(r, userId, matchId));
    if (index >= 0) return { row: index + 2, values: rows[index] };
    index = rows.findIndex(rowEmpty);
    return { row: index >= 0 ? index + 2 : lastRow + 1, values: null };
  };

  /**
   * Saves under the script lock. The cached snapshot knows the row of every prediction and the first free row,
   * so normally only that one row is read (to check it) and written; the whole sheet is read only as a fallback.
   */
  const save = (user, payload) => {
    const error = validate(payload);
    if (error) Api.fail('VALIDATION', error);

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) Api.fail('BUSY', 'Server occupato, riprova');
    try {
      const snapshot = Store.get();
      const match = snapshot.matches.find((m) => m.matchId === payload.matchId);
      if (!match) Api.fail('NOT_FOUND', 'Partita non trovata');
      if (Matches.isLocked(match, Date.now(), snapshot.config.lockMinutesBeforeKickoff)) Api.fail('LOCKED', 'Pronostico chiuso: la partita è già iniziata');

      const sheet = Sheets.sheet('Predictions');
      const header = sheet.getRange(1, 1, 1, INPUT_COLUMNS.length).getValues()[0].map(String);
      if (INPUT_COLUMNS.some((name, i) => header[i] !== name)) throw new Error(`Predictions: le prime colonne devono essere ${INPUT_COLUMNS.join(',')}`);

      const cached = snapshot.predictions.find((p) => p.userId === user.userId && p.matchId === match.matchId);
      let row = cached && cached.row ? cached.row : snapshot.nextFreeRow;
      let values = row ? sheet.getRange(row, 1, 1, INPUT_COLUMNS.length).getValues()[0] : null;
      const ok = values && (cached ? rowIs(values, user.userId, match.matchId) : rowEmpty(values));
      if (!ok) ({ row, values } = findRow(sheet, user.userId, match.matchId));
      const existing = values && rowIs(values, user.userId, match.matchId);

      const totalColumns = sheet.getLastColumn();
      if (row > sheet.getLastRow() && totalColumns > INPUT_COLUMNS.length) {
        // No pre-filled row left: copy the formula columns from row 2.
        const width = totalColumns - INPUT_COLUMNS.length;
        const formulas = sheet.getRange(2, INPUT_COLUMNS.length + 1, 1, width).getFormulasR1C1();
        sheet.getRange(row, INPUT_COLUMNS.length + 1, 1, width).setFormulasR1C1(formulas);
      }

      const now = Api.nowIso();
      const createdAt = existing && values[4] ? values[4] : now;
      sheet.getRange(row, 5, 1, 2).setNumberFormat('@');
      sheet.getRange(row, 1, 1, INPUT_COLUMNS.length).setValues([[user.userId, match.matchId, payload.predHome, payload.predAway, createdAt, now]]);
      SpreadsheetApp.flush(); // the write must be visible to the next request before the lock is released
      Store.patchPrediction(
        { userId: user.userId, matchId: match.matchId, predHome: payload.predHome, predAway: payload.predAway, row },
        existing ? null : row + 1,
      );
      return { matchId: match.matchId, predHome: payload.predHome, predAway: payload.predAway, updatedAt: now };
    } finally {
      lock.releaseLock();
    }
  };

  return { load, loadAll, validate, save, rowIs, rowEmpty };
})();
