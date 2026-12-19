/**
 * football-data.org v4 client (INIT §5). One call returns the whole season.
 * The token is read from Script Properties and never logged.
 */
const FootballData = (() => {
  const BASE_URL = 'https://api.football-data.org/v4';

  const header = (response, name) => {
    const headers = response.getAllHeaders();
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? headers[key] : '';
  };

  /**
   * Returns { ok: true, matches, remaining } or { ok: false, code, error }.
   * Never throws for HTTP errors: the caller logs and leaves the sheet untouched.
   */
  const fetchSeason = (competition, season) => {
    const token = PropertiesService.getScriptProperties().getProperty('FOOTBALL_DATA_TOKEN');
    if (!token) return { ok: false, code: 0, error: 'Proprieta FOOTBALL_DATA_TOKEN mancante' };

    const url = `${BASE_URL}/competitions/${encodeURIComponent(competition)}/matches?season=${encodeURIComponent(season)}`;
    let response;
    try {
      response = UrlFetchApp.fetch(url, { headers: { 'X-Auth-Token': token }, muteHttpExceptions: true });
    } catch (e) {
      return { ok: false, code: 0, error: `Rete: ${e.message}` };
    }

    const code = response.getResponseCode();
    if (code === 429) {
      return { ok: false, code, error: `Troppe richieste, riprovare tra ${header(response, 'X-RequestCounter-Reset') || '?'}s` };
    }
    if (code === 403) return { ok: false, code, error: 'Accesso negato: chiave non valida o competizione non inclusa nel piano' };
    if (code === 400 || code === 401) return { ok: false, code, error: 'Chiave API non valida' };
    if (code !== 200) return { ok: false, code, error: `HTTP ${code}: ${response.getContentText().slice(0, 200)}` };

    let data;
    try {
      data = JSON.parse(response.getContentText());
    } catch (e) {
      return { ok: false, code, error: 'Risposta non JSON' };
    }
    if (!Array.isArray(data.matches)) return { ok: false, code, error: 'Risposta senza elenco partite' };
    return { ok: true, matches: data.matches, remaining: header(response, 'X-Requests-Available-Minute') };
  };

  return { fetchSeason };
})();
