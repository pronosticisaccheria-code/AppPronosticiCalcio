/**
 * Read-only setup check. Run checkSetup() from the Apps Script editor and read the log.
 * It verifies sheet structure, script properties and football-data.org access.
 * It never writes to the spreadsheet and never logs secret values.
 */
const Diagnostics = (() => {
  const EXPECTED_SHEETS = ['Leaderboard', 'Config', 'Phases', 'Users', 'Matches', 'Predictions', 'PointsByMatchday', 'Log'];
  const TEAM_ALIASES = { 'Venezia FC': 'Venezia', 'Como 1907': 'Como' };

  const readTable = (sheet) => {
    const values = sheet.getDataRange().getValues();
    const header = values.shift();
    return values
      .filter((row) => row[0] !== '')
      .map((row) => Object.fromEntries(header.map((name, i) => [name, row[i]])));
  };

  const header = (response, name) => {
    const headers = response.getAllHeaders();
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? headers[key] : '(assente)';
  };

  const run = () => {
    const out = [];
    const ss = SpreadsheetApp.getActive();
    out.push(`Foglio: ${ss.getName()}`);

    const missing = EXPECTED_SHEETS.filter((name) => !ss.getSheetByName(name));
    out.push(missing.length ? `Schede mancanti: ${missing.join(', ')}` : 'Schede: tutte presenti');

    const props = PropertiesService.getScriptProperties();
    ['FOOTBALL_DATA_TOKEN', 'GOOGLE_CLIENT_ID'].forEach((key) => {
      out.push(`Proprieta ${key}: ${props.getProperty(key) ? 'presente' : 'MANCANTE'}`);
    });

    const config = Object.fromEntries(readTable(ss.getSheetByName('Config')).map((r) => [r.key, r.value]));
    out.push(`Config: season=${config.season}, competition=${config.competition}, pointsSign=${config.pointsSign}, pointsExact=${config.pointsExact}`);

    const users = readTable(ss.getSheetByName('Users'));
    const matches = readTable(ss.getSheetByName('Matches'));
    const predictions = readTable(ss.getSheetByName('Predictions'));
    out.push(`Righe: Users=${users.length}, Matches=${matches.length}, Predictions=${predictions.length}`);

    const url = `https://api.football-data.org/v4/competitions/${config.competition}/matches?season=${config.season}`;
    const response = UrlFetchApp.fetch(url, {
      headers: { 'X-Auth-Token': props.getProperty('FOOTBALL_DATA_TOKEN') },
      muteHttpExceptions: true,
    });
    out.push(`API: HTTP ${response.getResponseCode()}, richieste rimaste nel minuto=${header(response, 'x-requests-available-minute')}, reset tra ${header(response, 'X-RequestCounter-Reset')}s`);
    if (response.getResponseCode() !== 200) {
      out.push(`API errore: ${response.getContentText().slice(0, 300)}`);
      return out.join('\n');
    }

    const data = JSON.parse(response.getContentText());
    out.push(`API: ${data.resultSet.count} partite, ${data.resultSet.played} giocate`);

    const name = (team) => TEAM_ALIASES[team.shortName] || team.shortName;
    const apiByKey = new Map(data.matches.map((m) => [`${m.matchday}|${name(m.homeTeam)}|${name(m.awayTeam)}`, m]));
    let equal = 0;
    const notFound = [];
    const different = [];
    matches.forEach((m) => {
      const api = apiByKey.get(`${m.matchday}|${m.homeTeam}|${m.awayTeam}`);
      if (!api) { notFound.push(`${m.matchday} ${m.homeTeam}-${m.awayTeam}`); return; }
      const sheetScore = m.homeGoals === '' ? 'n.d.' : `${m.homeGoals}-${m.awayGoals}`;
      const apiScore = api.score.fullTime.home === null ? 'n.d.' : `${api.score.fullTime.home}-${api.score.fullTime.away}`;
      if (sheetScore === apiScore) equal += 1;
      else different.push(`${m.matchday} ${m.homeTeam}-${m.awayTeam}: foglio ${sheetScore}, API ${apiScore}`);
    });
    out.push(`Confronto: ${equal} uguali, ${notFound.length} non trovate, ${different.length} diverse`);
    notFound.slice(0, 10).forEach((s) => out.push(`  non trovata: ${s}`));
    different.slice(0, 10).forEach((s) => out.push(`  diversa: ${s}`));
    return out.join('\n');
  };

  return { run };
})();

function checkSetup() {
  Logger.log(Diagnostics.run());
}
