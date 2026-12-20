# INIT — Contesto e specifiche

> Documenti del progetto (leggerli in quest'ordine a inizio sessione):
> **INIT.md** (cosa si costruisce) → **STEPS.md** (a che punto siamo) → **DIRECTIONS.md** (come lavorare) → **THINKING.md** (decisioni e domande aperte).
> Se codice e documenti non concordano, fermarsi e segnalarlo.

## 1. Il progetto
Web app gratuita in cui un gruppo di amici inserisce i pronostici sulle partite di Serie A prima del calcio d'inizio. I risultati vengono scaricati automaticamente e la classifica si aggiorna da sola. Sostituisce un foglio Excel su Drive compilato a mano.

**Obiettivi**
1. Login con account Google; entra solo chi è nella whitelist.
2. Inserimento pronostici da telefono/PC, bloccato al calcio d'inizio (controllo lato server).
3. Calendario e risultati automatici da football-data.org.
4. Classifica e statistiche, interfaccia mobile-first installabile (PWA).
5. Pronostici altrui nascosti fino al calcio d'inizio.

**Vincoli non negoziabili**
- Costo zero: niente servizi a pagamento, carta di credito o dominio.
- Nessun server proprio: backend = Google Apps Script, frontend = GitHub Pages.
- Database = Google Sheet, **privato** all'admin (gli amici non hanno accesso al file).
- Chiave API solo nelle Script Properties, mai nel frontend o nel repo.
- **Setup riproducibile**: lo sviluppatore costruisce e testa con i propri account, poi reinstalla tutto da zero sugli account del gruppo (lo sviluppatore non gioca). Nessun valore legato a un account scritto nel codice.

**Attori**: sviluppatore (costruisce), admin (account Google dedicato del gruppo, possiede tutto), giocatore (qualsiasi account Google in whitelist).

## 2. Architettura
```
Browser/PWA (GitHub Pages) ── login GIS → ID token
   │ POST text/plain {action, idToken, payload}
   ▼
Apps Script Web App ("Esegui come: me", accesso "Chiunque")
   1. verifica token (oauth2.googleapis.com/tokeninfo, cache)
   2. controlla whitelist   3. esegue azione (LockService sulle scritture)
   ▼
Google Sheet privato  ◄── trigger a tempo syncMatches() ──► football-data.org
```

**Nodi** (tutti dell'admin): account Google · Google Sheet · Apps Script collegato al foglio · progetto Google Cloud (solo OAuth Client ID, scope `openid email profile`) · repo GitHub + Pages · account football-data.org (chiave gratuita, competizione `SA`).

**Struttura del repo**
```
docs/      documentazione (non pubblicata)
backend/   Apps Script gestito con clasp (appsscript.json, .claspignore, moduli .js; .clasp.json reale NON committato, modello in .clasp.example.json)
frontend/  sito statico: index.html, config.js (SCRIPT_URL, GOOGLE_CLIENT_ID: pubblici), js/, css/, manifest, sw.js
.github/workflows/  deploy di frontend/ su Pages
```

## 3. Modello dati (Google Sheet)
Riga 1 = intestazioni; il codice trova le colonne **per nome**. Orari in ISO 8601 UTC come testo. Schede create da `setup()` (idempotente).
Riferimento concreto: `sheet/Pronostici Serie A 2026-2027 - automatico v2.xlsx` (già migrato dal vecchio foglio, con formule). Le colonne **calcolate** (intestazione azzurra) sono di comodo per l'uso manuale: l'app NON le legge né le scrive, calcola tutto nel codice.

| Scheda | Colonne |
|---|---|
| `Config` | key, value, description — chiavi: season (2026 = 2026/27), competition (SA), pointsSign (1), pointsExact (2), pointsMissing (0), perfectMatchdayPoints (30, vuoto = disattivato), lockMinutesBeforeKickoff (0), syncEveryMinutes, appTitle |
| `Phases` | phase, fromMatchday, toMatchday — Apertura 1–19, Clausura 20–38 |
| `Users` | userId (chiave stabile, es. `mario`), nickname, email (minuscolo, usata per il login), role (player/admin), active (TRUE/FALSE), avatarUrl, createdAt, lastLoginAt |
| `Matches` | matchId (chiave), season, matchday, kickoffUtc, status, homeTeam, awayTeam, homeCrest, awayCrest, homeGoals, awayGoals, manualOverride, updatedAt · calcolata: phase |
| `Predictions` | userId, matchId, predHome, predAway, createdAt, updatedAt — max una riga per (userId, matchId) · calcolate: matchday, phase, homeGoals, awayGoals, pointsSign, pointsExact, points |
| `Leaderboard`, `PointsByMatchday` | Solo formule (classifiche Generale/Apertura/Clausura, punti per giornata). L'app non le usa |
| `Storico` | season, table, pos, nickname, points, exact, signs, perfect, closedAt — classifiche finali delle stagioni chiuse (solo chi ha giocato); scritta da "Chiudi stagione", letta dall'Albo d'oro |
| `Archivio <stagione>` | matchday, kickoffUtc, homeTeam, awayTeam, homeGoals, awayGoals, status, nickname, predHome, predAway, points — i pronostici di una stagione chiusa, come valori |
| `Log` | timestamp, level, source, message — solo le ultime ~500 righe, mai token o chiavi |

- I pronostici sono legati a `userId`, non all'email: le email degli amici si possono aggiungere/cambiare dopo senza toccare lo storico. Login: email del token → riga di `Users` → userId.
- **matchId provvisori**: i dati importati usano `giornata*100 + n` (es. 1503). Alla prima sync con football-data, `setup`/`syncMatches` deve associare ogni partita locale all'ID API tramite (matchday, homeTeam, awayTeam), con una tabella di corrispondenza dei nomi squadra, e aggiornare i matchId anche in `Predictions`. Poi si usano solo gli ID API.

Script Properties: `FOOTBALL_DATA_TOKEN` (chiave football-data, già impostata), `GOOGLE_CLIENT_ID`, `SESSION_SECRET` (creato da `setup()`; cambiarlo disconnette tutti i dispositivi), `LAST_SYNC` (scritto dalla sync).
**Cambio stagione** (menu **Pronostici** del foglio, `season.js`): *Chiudi stagione* (fine maggio: sync finale, tutte le partite finite — altrimenti chiede di scrivere CHIUDI —, scrive `Archivio <stagione>` e poi `Storico`, ferma il trigger); *Nuova stagione* (solo dopo la chiusura, quando football-data ha il calendario: svuota i dati di Matches e Predictions lasciando le formule, `season` + 1, carica il calendario, `setup()`; conferma scrivendo NUOVA). Entrambi rifiutano senza toccare il foglio se un controllo fallisce.

Stati partita dell'API: SCHEDULED, TIMED, IN_PLAY, PAUSED, FINISHED, POSTPONED, SUSPENDED, CANCELLED, AWARDED. Gol da `score.fullTime`. Se `manualOverride` = TRUE la sync non tocca i gol. football-data a volte alterna una copia vecchia della stagione a quella aggiornata (visto il 2026-12-20): se la risposta riporta una partita gia FINISHED/AWARDED con i gol a SCHEDULED/TIMED/IN_PLAY/PAUSED, la sync la scarta tutta (foglio intatto, WARN nel Log) e riprova al giro dopo; anche Chiudi stagione rifiuta.

## 4. API (frontend ↔ Apps Script)
- Un solo endpoint `/exec`. Sempre **POST** con `Content-Type: text/plain;charset=utf-8` e corpo JSON (niente preflight CORS, niente header personalizzati). `doGet` = solo controllo di stato.
- Richiesta: `action`, `token`, `payload`. `token` = ID token Google (primo accesso) oppure token di sessione `s1.…` del backend (THINKING D-21). Risposta: `ok: true, data` (+ `session`: nuovo token di sessione da salvare sul dispositivo, dopo un login Google o quando mancano meno di 15 giorni alla scadenza dei 60) oppure `ok: false, error: {code, message}`.
- Codici di errore: `INVALID_TOKEN` (il frontend rinnova il token e riprova una volta), `NOT_AUTHORIZED`, `FORBIDDEN`, `LOCKED`, `VALIDATION`, `NOT_FOUND`, `BUSY` (riprova), `INTERNAL`.

| Azione | Payload | Restituisce |
|---|---|---|
| `ping` (senza token) | — | versione API, ora del server |
| `bootstrap` | matchday? | me, config, phases, players (giocatori attivi, con `avatar` link o `avatarVer`), currentMatchday, lastMatchday, giornata con partite e miei pronostici, classifiche (+ `hall`, Albo d'oro), `seasonClosed` (stagione chiusa, nuova non ancora caricata), serverTimeUtc |
| `getMatchday` | matchday | partite con `locked` (calcolato dal server), mio pronostico, miei punti, pronostici altrui **solo se locked**, `perfect` (punti della giornata perfetta oppure null) |
| `getMatchdays` | from, to (al massimo 7 giornate) | `{ matchdays: [giornata, …], serverTimeUtc }`, stesso formato di `getMatchday` (precaricamento) |
| `getHistory` | — | `{ lastMatchday, phases, players: [{ userId, nickname, points[], exact[], perfect[] }] }`: punti per giornata di ogni giocatore attivo fino all'ultima giornata con risultati (giornata perfetta inclusa), per la sezione Gara |
| `savePrediction` | matchId, predHome, predAway | pronostico salvato (inte| `saveAvatar` | image (data URL jpeg/png/webp ≤ 40.000 caratteri; vuoto = togli) | foto profilo salvata in `Users.avatarUrl` (solo la propria) |
| `getAvatars` | — | `{ userId: dataUrl }` delle foto caricate dall'app (chiamata solo quando cambia un `avatarVer`) |
ri 0–20, partita non bloccata) |
| `getLeaderboard` | — | tabelle Generale, Apertura, Clausura lette dalla scheda `Leaderboard` (pos, nickname, punti, esatti, segni, bonus, `me`) + `hall`: stagioni chiuse dallo `Storico`, la più recente prima: `{ season, label, tables: [{ name, podium: [{ pos, nickname, points }] }], perfect: { count, nicknames } \| null }` |
| `adminSync` (admin) | — | resoconto della sincronizzazione |
| `adminUpsertUser` (admin, fase 5) | email, nickname, role, active | utente |

Blocco e giornata corrente: THINKING D-19. Punti: letti dalle colonne calcolate di `Predictions` (D-18). `lastLoginAt` si aggiorna a ogni `bootstrap`. `avatarUrl`: foto caricata dall'app (data URL), link https scritto a mano, oppure vuoto/`none` (iniziali).

Le modifiche all'API si scrivono prima qui, poi nel backend, poi nel frontend.

## 5. Client football-data.org (da docs.football-data.org/general/v4)
- Base `https://api.football-data.org/v4`, header `X-Auth-Token: <chiave>`.
- Una sola chiamata per tutta la stagione: `GET /competitions/SA/matches?season=<anno>` → `matches[]` (+ `resultSet`). Filtri utili: `matchday`, `status`, `dateFrom`/`dateTo` (yyyy-MM-dd).
- Campi usati: `id`, `utcDate`, `status`, `matchday`, `homeTeam`/`awayTeam` (`id`, `name`, `shortName`, `tla`, `crest`), `score.fullTime.home/away` (null se non giocata; in Serie A `fullTime` è il risultato finale), `lastUpdated`.
- Stati: SCHEDULED (data indicativa), TIMED (orario definitivo), IN_PLAY, PAUSED, FINISHED, SUSPENDED, POSTPONED, CANCELLED, AWARDED. Punti assegnati solo con FINISHED (o AWARDED, vedi Q-09).
- Limiti piano gratuito: 10 richieste/minuto. Header di risposta **reali** (verificati 2026-12-19; la documentazione riporta nomi diversi): `X-Requests-Available-Minute` (richieste rimaste nel minuto), `X-RequestCounter-Reset` (secondi al reset), `X-API-Version`, `X-Authenticated-Client`. Leggere gli header senza distinguere maiuscole/minuscole.
- Errori: corpo `{ "error": "..." }`. 400 filtro non valido, 403 risorsa non inclusa nel piano o chiave errata, 404 inesistente, 429 troppe richieste (aspettare `X-RequestCounter-Reset` secondi), 5xx problema del fornitore → riprovare al giro successivo.
- **Verificato con chiamata reale (2026-12-19)**: SA disponibile nel piano gratuito; stagione 2026 = 380 partite, tutte `REGULAR_SEASON`, `duration` sempre `REGULAR`; risultati aggiornati la notte stessa (`lastUpdated`). `competitions/SA` restituisce anche `currentSeason.currentMatchday`.
- Le partite `SCHEDULED` hanno un `utcDate` **provvisorio a mezzanotte** (es. `2027-01-31T00:00:00Z`): l'orario vero arriva quando passano a `TIMED`. Vedi THINKING D-16 per il blocco.
- **Nomi squadra**: usare `shortName`, con due alias verso i nomi del foglio: `Venezia FC` → `Venezia`, `Como 1907` → `Como`. Con (matchday, casa, trasferta) tutte le 380 partite del foglio trovano la corrispondenza nell'API e i 150 risultati già registrati coincidono: la rimappatura dei matchId (§3) è sicura.

## 6. Punteggio
**STATO: CONFERMATA** (2026-12-19). Ricavata dal vecchio foglio (dove i punti erano scritti a mano) e verificata su 1.050 pronostici.

- Il pronostico è il **risultato esatto** (gol casa – gol trasferta). Si pronosticano **tutte le 10 partite** di ogni giornata.
- **Segno 1X2 indovinato: 1 punto** (`pointsSign`).
- **Risultato esatto: +2 punti** (`pointsExact`), quindi 3 in totale.
- Altrimenti 0. **Pronostico non inserito: 0.**
- Il pronostico si chiude **all'inizio della singola partita**.
- Due classifiche separate per **fase**: Apertura (giornate 1–19) e Clausura (20–38), più una Generale. Si possono aggiungere giocatori a stagione in corso: per le giornate precedenti hanno semplicemente 0.
- Spareggi (confermati): 1) punti, 2) numero di risultati esatti della stessa fase, 3) ordine di `Users`.
- **Giornata perfetta (CONFERMATO, sostituisce il vecchio bonus segni di fase)**: chi indovina **tutti** i segni di una giornata prende `perfectMatchdayPoints` punti fissi (30) **al posto** della somma della giornata: i risultati esatti non si aggiungono (10 segni con 4 esatti = 30). Contano tutte le partite della giornata tranne le annullate; le rinviate restano nella loro giornata, che resta in sospeso (punti normali) fino al recupero. Pronostico mancante = segno sbagliato. Nessuna soglia parziale. Vuoto in Config = regola disattivata. Formule scritte da `setup()` (`backend/scoring.js`, THINKING D-22); in classifica la colonna Bonus = numero di giornate perfette.
- Partite rinviate/annullate/a tavolino: vedi THINKING Q-09.

Casi di test:
| Risultato | Pronostico | Punti |
|---|---|---|
| 2-1 | 2-1 | 3 |
| 2-1 | 3-0 | 1 |
| 1-1 | 0-0 | 1 |
| 1-1 | 2-2 | 1 |
| 1-1 | 1-1 | 3 |
| 0-2 | 1-3 | 1 |
| 2-1 | 1-2 | 0 |
| 0-0 | 1-0 | 0 |
| qualsiasi | non inserito | 0 |
| non ancora giocata | qualsiasi | 0 |

Controllo incrociato: i totali Apertura ricalcolati (giornate 1–15, 7 giocatori) coincidono con il vecchio foglio tranne 4 errori di trascrizione manuale (un giocatore con +14 punti non dovuti, due giocatori con −1 ciascuno). I valori di riferimento si ottengono dalla scheda `Leaderboard` del foglio automatico.
