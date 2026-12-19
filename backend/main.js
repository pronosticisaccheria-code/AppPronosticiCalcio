/**
 * Functions to run from the Apps Script editor (and the trigger handler).
 *   setup()        idempotent: checks sheets, adds missing Config keys, installs the sync trigger (one only)
 *   syncPreview()  simulation: logs what a sync would change, writes nothing
 *   syncNow()      real sync now
 *   stopSync()     removes the sync trigger
 *   syncTick()     trigger handler, do not run by hand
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
    ['bonusSignsThreshold', '', 'Segni giusti nella fase per il bonus (vuoto = bonus disattivato)'],
    ['bonusPoints', '', 'Punti del bonus segni di fase (vuoto = disattivato)'],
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

    const wanted = Number((toAdd.find(([k]) => k === 'syncEveryMinutes') || [])[1] || cfg.syncEveryMinutes);
    const minutes = ALLOWED_MINUTES.includes(wanted) ? wanted : 15;
    if (minutes !== wanted) out.push(`syncEveryMinutes=${cfg.syncEveryMinutes} non valido (ammessi ${ALLOWED_MINUTES.join(', ')}): uso 15`);
    const removed = removeTriggers();
    ScriptApp.newTrigger(TRIGGER_HANDLER).timeBased().everyMinutes(minutes).create();
    out.push(`Trigger: ${removed ? `sostituito (${removed} vecchio/i rimosso/i)` : 'creato'}, controllo ogni ${minutes} minuti`);
    Sheets.log('INFO', 'setup', out.join(' | '));
    return out.join('\n');
  };

  return { run, removeTriggers };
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
