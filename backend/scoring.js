/**
 * Matchday scoring formulas in PointsByMatchday and Leaderboard (THINKING D-22), written by setup().
 *
 * Rule: a matchday is "perfect" for a player when every valid match of it (CANCELLED excluded,
 * postponed ones included) has a result and the player got its sign right. A perfect matchday is worth
 * exactly `perfectMatchdayPoints` (exact results add nothing); otherwise it is the sum of the match points.
 * A missing prediction is a wrong sign. While a match of the matchday is still to be played the
 * matchday scores normally. Empty `perfectMatchdayPoints` = rule switched off.
 *
 * PointsByMatchday layout (rows 2..39 = matchdays 1..38, one column per Users row 2..31):
 *   A matchday · B phase · C..AF points · AG valid matches · AH matches still to be played
 *   AJ..BM perfect flag (1/0)
 * Leaderboard: phase points and "Bonus" (= number of perfect matchdays) are read from those columns;
 * users with active = FALSE are left out (column A empty).
 *
 * `build` is pure (no Apps Script services) so it can be tested outside Apps Script.
 */
const Scoring = (() => {
  const USERS = 30;          // Users rows 2..31, same as the existing sheet formulas
  const MATCHDAYS = 38;      // PointsByMatchday rows 2..39
  const FIRST_POINTS = 3;    // column C
  const COL_VALID = 33;      // AG
  const COL_TODO = 34;       // AH
  const FIRST_FLAG = 36;     // AJ
  const LAST_COL = FIRST_FLAG + USERS - 1; // BM

  /** 1-based column number -> letters (1 = A, 27 = AA). */
  const letter = (n) => {
    let s = '';
    for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
    return s;
  };

  /**
   * Pure: every formula to write.
   * @param {Object} m  Matches column letters { matchday, status, homeGoals }
   * @param {Object} p  Predictions column letters { userId, matchday, pointsSign, points }
   * @param {number} predLastRow  last Predictions row covered by the ranges
   * @param {Object} u  Users column letters { active } (userId and nickname are always A and B)
   * @return {{ pbmHeader: string[][], pbm: string[][], leaderboard: Object<string, string[][]> }}
   *   pbmHeader = row 1 from AG to BM, pbm = rows 2..39 from C to BM, leaderboard = column letter -> rows 3..32
   */
  const build = (m, p, predLastRow, u) => {
    const pr = (c) => `Predictions!$${c}$2:$${c}$${predLastRow}`;
    const mr = (c) => `Matches!$${c}:$${c}`;
    const perfect = 'INDEX(Config!$B$1:$B$200,MATCH("perfectMatchdayPoints",Config!$A$1:$A$200,0))';
    const user = (k) => `Users!$A$${k + 2}`;
    const nameOf = (k) => `Users!$B$${k + 2}`;

    const pbmHeader = [[]];
    for (let col = COL_VALID; col <= LAST_COL; col++) {
      const k = col - FIRST_FLAG;
      let v = '';
      if (col === COL_VALID) v = 'partiteValide';
      else if (col === COL_TODO) v = 'daGiocare';
      else if (k >= 0) v = `=IF(${nameOf(k)}="","","perfetta "&${nameOf(k)})`;
      pbmHeader[0].push(v);
    }

    const pbm = [];
    for (let i = 0; i < MATCHDAYS; i++) {
      const r = i + 2;
      const row = [];
      for (let col = FIRST_POINTS; col <= LAST_COL; col++) {
        if (col < COL_VALID) {
          const k = col - FIRST_POINTS;
          const flag = `$${letter(FIRST_FLAG + k)}${r}`;
          const sum = `SUMIFS(${pr(p.points)},${pr(p.userId)},${user(k)},${pr(p.matchday)},$A${r})`;
          row.push(`=IF(${user(k)}="","",IF(${flag}=1,${perfect},${sum}))`);
        } else if (col === COL_VALID) {
          row.push(`=COUNTIFS(${mr(m.matchday)},$A${r},${mr(m.status)},"<>CANCELLED")`);
        } else if (col === COL_TODO) {
          row.push(`=COUNTIFS(${mr(m.matchday)},$A${r},${mr(m.status)},"<>CANCELLED",${mr(m.homeGoals)},"")`);
        } else if (col < FIRST_FLAG) {
          row.push('');
        } else {
          const k = col - FIRST_FLAG;
          const signs = `COUNTIFS(${pr(p.userId)},${user(k)},${pr(p.matchday)},$A${r},${pr(p.pointsSign)},">0")`;
          row.push(`=IF(OR(${user(k)}="",${perfect}="",$${letter(COL_VALID)}${r}=0,$${letter(COL_TODO)}${r}>0),0,IF(${signs}>=$${letter(COL_VALID)}${r},1,0))`);
        }
      }
      pbm.push(row);
    }

    const phaseCol = `PointsByMatchday!$B$2:$B$${MATCHDAYS + 1}`;
    // Leaderboard row k+3 is Users row k+2, i.e. column first+k of PointsByMatchday.
    const column = (c) => `PointsByMatchday!$${letter(c)}$2:$${letter(c)}$${MATCHDAYS + 1}`;
    const leaderboard = { A: [], C: [], D: [], E: [], F: [], G: [], H: [] };
    for (let k = 0; k < USERS; k++) {
      const r = k + 3;
      // A user with active = FALSE is hidden from the leaderboards (and cannot log in): an empty userId drops the row.
      const active = `Users!$${u.active}$${k + 2}`;
      leaderboard.A.push([`=IF(OR(${user(k)}="",NOT(OR(${active}=TRUE,${active}="TRUE"))),"",${user(k)})`]);
      const sumOf = (first, phase) => `=IF($A${r}="","",SUMIFS(${column(first + k)},${phaseCol},"${phase}"))`;
      leaderboard.C.push([sumOf(FIRST_POINTS, 'Apertura')]);
      leaderboard.D.push([sumOf(FIRST_FLAG, 'Apertura')]);
      leaderboard.E.push([`=IF($A${r}="","",C${r})`]);
      leaderboard.F.push([sumOf(FIRST_POINTS, 'Clausura')]);
      leaderboard.G.push([sumOf(FIRST_FLAG, 'Clausura')]);
      leaderboard.H.push([`=IF($A${r}="","",F${r})`]);
    }
    return { pbmHeader, pbm, leaderboard };
  };

  const EXPECTED_LEADERBOARD = { A: 'userId', C: 'PuntiApertura', D: 'BonusApertura', E: 'Apertura', F: 'PuntiClausura', G: 'BonusClausura', H: 'Clausura' };

  /** Writes the formulas into the live sheet. Returns one line for the setup log. */
  const install = () => {
    const pbm = Sheets.sheet('PointsByMatchday');
    const lb = Sheets.sheet('Leaderboard');
    const head = pbm.getRange(1, 1, MATCHDAYS + 1, 2).getValues();
    if (String(head[0][0]) !== 'matchday' || head.slice(1).some((r, i) => Number(r[0]) !== i + 1)) {
      return 'ERRORE PointsByMatchday: struttura inattesa (colonna A = matchday 1..38), formule non aggiornate';
    }
    const lbHead = lb.getRange(2, 1, 1, 8).getValues()[0];
    const wrong = Object.entries(EXPECTED_LEADERBOARD).filter(([c, name]) => String(lbHead[c.charCodeAt(0) - 65]) !== name);
    if (wrong.length) return `ERRORE Leaderboard: intestazioni inattese in riga 2 (${wrong.map(([c]) => c).join(', ')}), formule non aggiornate`;

    const lettersOf = (name, cols) => {
      const { col } = Sheets.readRange(name, Sheets.sheet(name).getLastColumn());
      const absent = cols.filter((c) => col[c] === undefined);
      if (absent.length) return { error: `ERRORE ${name}: colonne mancanti ${absent.join(', ')}` };
      return Object.fromEntries(cols.map((c) => [c, letter(col[c] + 1)]));
    };
    const m = lettersOf('Matches', ['matchday', 'status', 'homeGoals']);
    const p = lettersOf('Predictions', ['userId', 'matchday', 'pointsSign', 'points']);
    const u = lettersOf('Users', ['userId', 'nickname', 'active']);
    if (m.error || p.error || u.error) return m.error || p.error || u.error;
    if (u.userId !== 'A' || u.nickname !== 'B') return 'ERRORE Users: userId e nickname devono essere le colonne A e B, formule non aggiornate';

    const predLastRow = Math.max(Sheets.sheet('Predictions').getMaxRows(), 4001);
    const f = build(m, p, predLastRow, u);
    if (pbm.getMaxColumns() < LAST_COL) pbm.insertColumnsAfter(pbm.getMaxColumns(), LAST_COL - pbm.getMaxColumns());
    pbm.getRange(1, COL_VALID, 1, LAST_COL - COL_VALID + 1).setFormulas(f.pbmHeader);
    pbm.getRange(2, FIRST_POINTS, MATCHDAYS, LAST_COL - FIRST_POINTS + 1).setFormulas(f.pbm);
    Object.entries(f.leaderboard).forEach(([c, values]) => lb.getRange(`${c}3:${c}${USERS + 2}`).setFormulas(values));
    SpreadsheetApp.flush();
    if (/^#/.test(pbm.getRange(2, COL_VALID).getDisplayValue())) {
      return 'ERRORE PointsByMatchday: le formule non sono state accettate (controllare le impostazioni internazionali del foglio)';
    }
    return 'Punti per giornata: formule della giornata perfetta installate (classifica senza gli utenti non attivi)';
  };

  return { build, install, letter };
})();
