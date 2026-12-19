/**
 * Predictions: reading (points come from the sheet formulas, THINKING D-18) and saving with the kickoff lock.
 */
const Predictions = (() => {
  const INPUT_COLUMNS = ['userId', 'matchId', 'predHome', 'predAway', 'createdAt', 'updatedAt'];
  const MAX_GOALS = 20;

  // Empty cells and formula errors (e.g. "#ERROR!") become null.
  const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

  const load = () => {
    const { rows, col: c } = Sheets.readRange('Predictions');
    return rows
      .map((r, i) => ({ r, row: i + 2 }))
      .filter(({ r }) => r[c.userId] !== '' && r[c.matchId] !== '')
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
  };

  const isGoals = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_GOALS;

  /** Pure payload check: returns an error message or ''. */
  const validate = (payload) => {
    if (!Number.isInteger(payload.matchId) || payload.matchId <= 0) return 'matchId non valido';
    if (!isGoals(payload.predHome) || !isGoals(payload.predAway)) return `I gol devono essere numeri interi da 0 a ${MAX_GOALS}`;
    return '';
  };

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
      const { header, rows, col: c } = Sheets.readRange('Predictions', INPUT_COLUMNS.length);
      const totalColumns = sheet.getLastColumn();
      if (INPUT_COLUMNS.some((name, i) => header[i] !== name)) throw new Error(`Predictions: le prime colonne devono essere ${INPUT_COLUMNS.join(',')}`);

      let index = rows.findIndex((r) => String(r[c.userId]) === user.userId && Number(r[c.matchId]) === match.matchId);
      const existing = index >= 0;
      if (!existing) index = rows.findIndex((r) => r[c.userId] === '' && r[c.matchId] === '');
      const row = index >= 0 ? index + 2 : rows.length + 2;
      if (index < 0 && totalColumns > INPUT_COLUMNS.length) {
        // No pre-filled row left: copy the formula columns from row 2.
        const width = totalColumns - INPUT_COLUMNS.length;
        const formulas = sheet.getRange(2, INPUT_COLUMNS.length + 1, 1, width).getFormulasR1C1();
        sheet.getRange(row, INPUT_COLUMNS.length + 1, 1, width).setFormulasR1C1(formulas);
      }

      const now = Api.nowIso();
      const createdAt = existing && rows[index][c.createdAt] ? rows[index][c.createdAt] : now;
      const range = sheet.getRange(row, 1, 1, INPUT_COLUMNS.length);
      sheet.getRange(row, c.createdAt + 1, 1, 2).setNumberFormat('@');
      range.setValues([[user.userId, match.matchId, payload.predHome, payload.predAway, createdAt, now]]);
      SpreadsheetApp.flush();
      Store.patchPrediction({ userId: user.userId, matchId: match.matchId, predHome: payload.predHome, predAway: payload.predAway });
      return { matchId: match.matchId, predHome: payload.predHome, predAway: payload.predAway, updatedAt: now };
    } finally {
      lock.releaseLock();
    }
  };

  return { load, validate, save };
})();
