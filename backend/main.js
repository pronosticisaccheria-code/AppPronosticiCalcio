/**
 * Functions to run from the Apps Script editor (and the trigger handler).
 *   setup()        idempotent: checks sheets, adds missing Config keys, (re)writes the point formulas, installs the sync trigger
 *   syncPreview()  simulation: logs what a sync would change, writes nothing
 *   syncNow()      real sync now
 *   stopSync()     removes the sync trigger
 *   syncTick()     trigger handler, do not run by hand
 *   onEdit()       simple trigger: a manual edit of the sheet drops the API cache
 *   onOpen()       simple trigger: "Pronostici" menu with Chiudi stagione / Nuova stagione (Season)
 */
const Setup = (() => {
  // Built lazily: Apps Script may load main.js before sync.js.
  const required = () => ({
    Config: ['key', 'value', 'description'],
    Phases: ['phase', 'fromMatchday', 'toMatchday'],
    Users: ['userId', 'nickname', 'email', 'role', 'active', 'avatarUrl', 'createdAt', 'lastLoginAt'],
    Matches: Sync.DATA_COLUMNS,
    Predictions: ['userId', 'matchId', 'predHome', 'predAway', 'createdAt', 'updatedAt'],
    Log: ['timestamp', 'level', 'source', 'message'],
  });
  const CONFIG_DEFAULTS = [
    ['season', 2026, 'Anno di inizio della stagione (2026 = 2026/27)'],
    ['competition', 'SA', 'Codice competizione football-data.org'],
    ['pointsSign', 1, 'Punti per il segno 1X2 giusto'],
    ['pointsExact', 2, 'Punti in piu per il risultato esatto'],
    ['pointsMissing', 0, 'Punti per un pronostico non inserito'],
    ['perfectMatchdayPoints', 30, 'Punti fissi per una giornata con tutti i segni giusti, esatti esclusi (vuoto = regola disattivata)'],
    ['lockMinutesBeforeKickoff', 0, 'Minuti prima del calcio di inizio in cui si chiude il pronostico'],
    ['syncEveryMinutes', 15, 'Frequenza del controllo automatico: 5, 10, 15 o 30 (rieseguire setup dopo la modifica)'],
    ['appTitle', 'Pronostici Serie A', 'Titolo mostrato nell\'app'],
  ];
  const TRIGGER_HANDLER = 'syncTick';
  const ALLOWED_MINUTES = [5, 10, 15, 30];

  const removeTriggers = () => {
    let removed = 0;
    ScriptApp.getProjectTriggers()
      .filter((t) => t.getHandlerFunction() === TRIGGER_HANDLER)
      .forEach((t) => { ScriptApp.deleteTrigger(t); removed += 1; });
    return removed;
  };

  /** Room for predictions: data rows 2..PREDICTION_ROWS+1 (9 players x 380 matches = 3,420). */
  const PREDICTION_ROWS = 5000;
  const PRED_REF = /(Predictions!\$([A-Z]+)\$2:\$\2\$)(\d+)/g;

  /** Pure: widens every Predictions!$X$2:$X$n range in a formula to `lastRow` (never narrows). */
  const widenRefs = (formula, lastRow) => String(formula).replace(PRED_REF, (all, head, col, n) => (Number(n) < lastRow ? `${head}${lastRow}` : all));

  /**
   * Makes Predictions hold PREDICTION_ROWS rows: adds rows, copies the formula columns of row 2 down,
   * and widens the Predictions ranges used by the Leaderboard totals (PointsByMatchday is rewritten by Scoring).
   */
  const ensurePredictionRows = () => {
    const sheet = Sheets.sheet('Predictions');
    const lastRow = PREDICTION_ROWS + 1;
    const out = [];
    if (sheet.getMaxRows() < lastRow) {
      out.push(`righe ${sheet.getMaxRows() - 1} -> ${PREDICTION_ROWS}`);
      sheet.insertRowsAfter(sheet.getMaxRows(), lastRow - sheet.getMaxRows());
    }
    const width = sheet.getLastColumn();
    const top = sheet.getRange(2, 1, 1, width).getFormulas()[0];
    const bottom = sheet.getRange(lastRow, 1, 1, width).getFormulas()[0];
    const toCopy = top.map((f, j) => (f && !bottom[j] ? j + 1 : 0)).filter(Boolean);
    toCopy.forEach((c) => sheet.getRange(2, c).copyTo(sheet.getRange(3, c, lastRow - 2, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false));
    if (toCopy.length) out.push(`formule copiate fino alla riga ${lastRow} (${toCopy.length} colonne)`);

    const lb = Sheets.sheet('Leaderboard');
    const rows = lb.getLastRow() - 2;
    let widened = 0;
    if (rows > 0) {
      const range = lb.getRange(3, 1, rows, lb.getLastColumn());
      const formulas = range.getFormulas();
      for (let c = 0; c < formulas[0].length; c++) {
        const column = formulas.map((r) => r[c]);
        if (!column.every(Boolean)) continue; // only columns made entirely of formulas are rewritten
        const next = column.map((f) => widenRefs(f, lastRow));
        if (next.some((f, i) => f !== column[i])) {
          lb.getRange(3, c + 1, rows, 1).setFormulas(next.map((f) => [f]));
          widened += 1;
        }
      }
    }
    if (widened) out.push(`Leaderboard: ${widened} colonne estese alla riga ${lastRow}`);
    return `Predictions: ${out.length ? out.join(', ') : `spazio per ${PREDICTION_ROWS} pronostici gia pronto`}`;
  };

  /** Rewrites the Predictions point formulas so that they read pointsSign/pointsExact from Config (THINKING D-18). */
  const fixPointFormulas = () => {
    const sheet = Sheets.sheet('Predictions');
    const { col } = Sheets.readRange('Predictions', sheet.getLastColumn());
    const needed = ['predHome', 'predAway', 'homeGoals', 'awayGoals', 'pointsSign', 'pointsExact'];
    const absent = needed.filter((n) => col[n] === undefined);
    if (absent.length) return `Predictions: colonne mancanti per le formule dei punti: ${absent.join(', ')}`;
    // A1 notation, same style as the original sheet formulas.
    const letter = (name) => String.fromCharCode(65 + col[name]);
    const fromConfig = (key) => `INDEX(Config!$B$1:$B$200,MATCH("${key}",Config!$A$1:$A$200,0))`;
    const build = (i) => {
      const [ph, pa, hg, ag] = ['predHome', 'predAway', 'homeGoals', 'awayGoals'].map((n) => `${letter(n)}${i}`);
      const empty = `OR(${ph}="",${pa}="",${hg}="",${ag}="")`;
      return [
        `=IF(${empty},0,IF(SIGN(${ph}-${pa})=SIGN(${hg}-${ag}),${fromConfig('pointsSign')},0))`,
        `=IF(${empty},0,IF(AND(${ph}=${hg},${pa}=${ag}),${fromConfig('pointsExact')},0))`,
      ];
    };
    const n = sheet.getLastRow() - 1;
    if (n < 1) return 'Predictions: nessuna riga';
    const wanted = Array.from({ length: n }, (_, k) => build(k + 2));
    const signRange = sheet.getRange(2, col.pointsSign + 1, n, 1);
    const exactRange = sheet.getRange(2, col.pointsExact + 1, n, 1);
    const same = (range, j) => range.getFormulas().every(([f], k) => f.replace(/\s/g, '') === wanted[k][j]);
    const broken = /^#/.test(signRange.getCell(1, 1).getDisplayValue()) || /^#/.test(exactRange.getCell(1, 1).getDisplayValue());
    if (!broken && same(signRange, 0) && same(exactRange, 1)) return 'Predictions: formule dei punti gia collegate a Config';
    signRange.setFormulas(wanted.map((w) => [w[0]]));
    exactRange.setFormulas(wanted.map((w) => [w[1]]));
    SpreadsheetApp.flush();
    // A spreadsheet in a locale with ";" separators may refuse formulas written by code (seen with it_IT).
    if (/^#/.test(signRange.getCell(1, 1).getDisplayValue())) {
      return `ERRORE Predictions: le formule dei punti non sono state accettate (impostazioni internazionali del foglio: ${SpreadsheetApp.getActive().getSpreadsheetLocale()}). `
        + 'Impostare File > Impostazioni > Impostazioni internazionali = Stati Uniti e rieseguire setup().';
    }
    return `Predictions: formule dei punti collegate a Config (${n} righe)`;
  };

  const run = () => {
    const out = [];
    const ss = SpreadsheetApp.getActive();
    Object.entries(required()).forEach(([name, cols]) => {
      const s = ss.getSheetByName(name);
      if (!s) { out.push(`ERRORE scheda mancante: ${name}`); return; }
      const header = s.getRange(1, 1, 1, Math.max(s.getLastColumn(), 1)).getValues()[0].map(String);
      const missing = cols.filter((c) => !header.includes(c));
      out.push(missing.length ? `ERRORE ${name}: colonne mancanti ${missing.join(', ')}` : `${name}: ok`);
    });
    if (out.some((l) => l.startsWith('ERRORE'))) return `${out.join('\n')}\nSetup interrotto: correggere il foglio.`;

    const cfg = Sheets.config();
    const toAdd = CONFIG_DEFAULTS.filter(([key]) => !(key in cfg));
    if (toAdd.length) Sheets.sheet('Config').getRange(Sheets.sheet('Config').getLastRow() + 1, 1, toAdd.length, 3).setValues(toAdd);
    out.push(toAdd.length ? `Config: aggiunte ${toAdd.map(([k]) => k).join(', ')}` : 'Config: tutte le chiavi presenti');

    out.push(ensurePredictionRows());
    out.push(fixPointFormulas());
    out.push(Scoring.install());
    const old = ['bonusSignsThreshold', 'bonusPoints'].filter((k) => k in cfg);
    if (old.length) out.push(`Config: ${old.join(', ')} non sono piu usate (bonus di fase tolto), si possono cancellare`);
    out.push(Auth.ensureSecret() ? 'SESSION_SECRET creato (login ricordato sui dispositivi)' : 'SESSION_SECRET presente');

    const wanted = Number((toAdd.find(([k]) => k === 'syncEveryMinutes') || [])[1] || cfg.syncEveryMinutes);
    const minutes = ALLOWED_MINUTES.includes(wanted) ? wanted : 15;
    if (minutes !== wanted) out.push(`syncEveryMinutes=${cfg.syncEveryMinutes} non valido (ammessi ${ALLOWED_MINUTES.join(', ')}): uso 15`);
    const removed = removeTriggers();
    ScriptApp.newTrigger(TRIGGER_HANDLER).timeBased().everyMinutes(minutes).create();
    out.push(`Trigger: ${removed ? `sostituito (${removed} vecchio/i rimosso/i)` : 'creato'}, controllo ogni ${minutes} minuti`);
    Store.invalidate();
    Sheets.log('INFO', 'setup', out.join(' | '));
    return out.join('\n');
  };

  return { run, removeTriggers, widenRefs };
})();

function setup() {
  Logger.log(Setup.run());
}

function syncPreview() {
  Logger.log(Sync.run({ dryRun: true }));
}

function syncNow() {
  Logger.log(Sync.run({ source: 'manuale' }));
}

function stopSync() {
  const removed = Setup.removeTriggers();
  Sheets.log('INFO', 'setup', `Trigger rimossi: ${removed}`);
  Logger.log(`Trigger rimossi: ${removed}`);
}

function syncTick() {
  try {
    Sync.tick();
  } catch (e) {
    Sheets.log('ERROR', 'trigger', e.message);
    throw e;
  }
}

/** Simple trigger: any manual edit (Config, Users, manualOverride, ...) must be visible in the app at once. */
function onEdit() {
  Store.invalidate();
}

/** Simple trigger: adds the "Pronostici" menu to the spreadsheet (visible only to who can edit it). */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Pronostici')
    .addItem('Chiudi stagione…', 'menuCloseSeason')
    .addItem('Nuova stagione…', 'menuNewSeason')
    .addToUi();
}

function menuCloseSeason() {
  const ui = SpreadsheetApp.getUi();
  const season = Season.label(Sheets.config().season);
  const ok = ui.alert(`Chiudi stagione ${season}`,
    `Salva i pronostici della stagione ${season} e le classifiche finali nello Storico, poi ferma l'aggiornamento dei risultati.\n`
    + 'Da fare dopo l\'ultima giornata. Non cancella niente.', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  const result = Season.close();
  if (!result.open) { ui.alert(result.message); return; }
  // Matches still to play (e.g. a postponed match that will never be played): ask before closing anyway.
  const again = ui.prompt('Partite ancora da giocare', `${result.message}\n\nSe sono partite che non verranno piu giocate, scrivi CHIUDI per chiudere comunque.`, ui.ButtonSet.OK_CANCEL);
  if (again.getSelectedButton() !== ui.Button.OK || again.getResponseText().trim().toUpperCase() !== 'CHIUDI') { ui.alert('Stagione non chiusa. Foglio non modificato.'); return; }
  ui.alert(Season.close({ allowOpen: true }).message);
}

function menuNewSeason() {
  const ui = SpreadsheetApp.getUi();
  const cfg = Sheets.config();
  const next = Season.label(Number(cfg.season) + 1);
  const answer = ui.prompt(`Nuova stagione ${next}`,
    `Carica il calendario ${next} e AZZERA partite e pronostici della stagione ${Season.label(cfg.season)} (che deve essere gia chiusa).\n`
    + 'Giocatori, foto e regole restano. Per confermare scrivi NUOVA.', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  if (answer.getResponseText().trim().toUpperCase() !== 'NUOVA') { ui.alert('Annullato: non hai scritto NUOVA. Foglio non modificato.'); return; }
  ui.alert(Season.start().message);
}
