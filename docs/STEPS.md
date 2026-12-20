# STEPS — Roadmap, test e diario

Regole: uno step alla volta e in ordine. Uno step si spunta `[x]` solo quando i criteri di accettazione sono verificati. 👤 = azione manuale dell'utente: il modello dà istruzioni numerate e precise e aspetta la conferma. A fine sessione si aggiorna il **Diario** in fondo.

Account di test: **A** admin/proprietario, **B** giocatore, **C** non in whitelist.

## Fase 0 — Preparazione
- [x] 0.1 Leggere il vecchio foglio e compilare INIT §6 Punteggio; farlo confermare.
- [x] 0.1b Creare il foglio automatico con la nuova struttura e lo storico migrato (`sheet/Pronostici Serie A 2026-2027 - automatico v2.xlsx`, con il bonus).
- [x] 0.2 Chiudere le domande bloccanti in THINKING (Q-01, Q-02, Q-03, Q-04).
- [x] 0.3 👤 Account di test A, B, C.
- [x] 0.4 Struttura del repo `AppScommesseCalcio` (git locale inizializzato con remote GitHub, nessun commit ancora) (INIT §2), `.gitignore`, README di root che rimanda a `docs/`, `frontend/privacy.html` (informativa breve: quali dati si usano — email, nome, pronostici — e perché; serve per il branding di Google Auth Platform).
- [x] 0.5 👤 Node.js LTS, `npm i -g @google/clasp`, `clasp login`, Apps Script API attiva (script.google.com/home/usersettings).

## Fase 1 — Foglio e sincronizzazione
- [x] 1.1 👤 Caricare su Drive il foglio automatico e convertirlo in Google Sheet (File → Salva come Fogli Google) + script collegato; collegare `backend/` con clasp.
- [x] 1.2 `setup()` idempotente (`backend/main.js`): controlla schede e intestazioni, aggiunge le chiavi mancanti di Config, installa il trigger. Eseguito: tutte le schede ok. (Creare da zero schede e formule non è previsto: per la consegna si ricarica il foglio modello vuoto.)
- [x] 1.3 👤 Chiave football-data.org nelle Script Properties (`FOOTBALL_DATA_TOKEN`).
- [x] 1.4 (scritto in `backend/footballData.js`; accesso verificato anche da Apps Script con `checkSetup()`: schede e proprietà ok, HTTP 200, 377 risultati uguali, 3 diverse = partite della 16ª già giocate) Client football-data secondo INIT §5 (`GET /v4/competitions/SA/matches?season=<anno>`, header `X-Auth-Token`), gestione 429/403, log.
- [x] 1.5 Sync (`backend/sync.js`; dall'editor `syncPreview()` = simulazione, `syncNow()` = reale): aggiorna o inserisce per matchId, rispetta `manualOverride`, gestisce i rinvii. Alla prima esecuzione rimappa i matchId provvisori sugli ID API (INIT §3, D-15) anche in `Predictions`. Logica testata in locale su dati veri (19 controlli ok: 380 ID e 1.108 pronostici rimappati, seconda esecuzione senza modifiche, override, annullate, nuove partite, decisione del trigger).
- [x] 1.6 Trigger `syncTick` ogni `syncEveryMinutes` (15): chiama l'API solo se una partita è iniziata da meno di 24 h e non è ancora chiusa, più un giro al giorno dopo le 4:00; `stopSync()` lo rimuove.

✅ Accettazione: `Matches` contiene tutta la stagione con i risultati giocati; `setup()` e `syncMatches()` lanciate due volte non creano duplicati; un solo trigger; chiave sbagliata → riga ERROR nel Log, foglio intatto; `manualOverride` rispettato.

## Fase 2 — Backend API e autenticazione
- [x] 2.1 👤 Progetto Google Cloud (pubblicata In produzione, nessuna verifica richiesta): consenso Esterno, In produzione, scope base; Client ID "Applicazione web" con origini `https://<utente>.github.io`, `http://localhost`, `http://localhost:5500` (nessun redirect URI, nessun logo per evitare la verifica); Client ID nelle Script Properties.
- [x] 2.2 Router `doPost`/`doGet` (`api.js`) con il formato di INIT §4 ed errori centralizzati. Scritto e testato in locale.
- [x] 2.3 Auth (`auth.js`): verifica token (`aud`, `iss`, `exp`, `email_verified`) + cache + whitelist + `lastLoginAt`. Verificato con gli account B e C.
- [x] 2.4 Azioni `ping`, `bootstrap`, `getMatchday`, `savePrediction` (blocco al kickoff, LockService), `getLeaderboard`, `adminSync` (`views.js`, `matches.js`, `predictions.js`, `leaderboard.js`). Logica pura testata in locale (blocco, giornata corrente, validazione, visibilità, classifica). Pagina di prova: `tools/api-test.html` servita su `http://localhost:5500`.
- [x] 2.5 👤 Deploy web app: Esegui come Me, accesso Chiunque → URL `/exec`.

✅ Accettazione:
- Senza token / token falso / `aud` diverso → `INVALID_TOKEN`; C oppure B con active = FALSE → `NOT_AUTHORIZED`.
- B salva un pronostico → una riga; lo modifica → stessa riga aggiornata; due salvataggi simultanei → nessun duplicato.
- Al limite: kickoff − 1 s salva, kickoff esatto → `LOCKED`.
- Pronostici altrui mai visibili prima del kickoff; B su `adminSync` → `FORBIDDEN`.
- Payload non validi (negativi, decimali, stringhe, > 20, campi mancanti) → `VALIDATION`.

## Fase 3 — Punteggio e classifica
- [x] 3.1 Formule dei punti in Predictions che leggono `Config` (D-18), corrette da `setup()` (verificato: foglio senza errori dopo il passaggio a locale Stati Uniti).
- [x] 3.2 Verifica delle formule con la tabella di casi di INIT §6 (motore di calcolo in locale: tutti i casi ok; punti reali controllati a mano nel bootstrap).
- [x] 3.3 `getLeaderboard` che legge la scheda `Leaderboard`.

✅ Accettazione: tutti i casi di test passano; i punti coincidono con quelli del vecchio Excel sugli stessi dati.

## Fase 4 — Frontend MVP
- [x] 4.1 Libreria UI e stile confermati (THINKING D-09, Q-08: stile D).
- [x] 4.2 Scheletro (`frontend/index.html`, `css/app.css`, `js/app.js` con Alpine) + `config.js` (pubblico) + client API unico `js/api.js` (sessione ricordata D-21, nuovo tentativo su rete/BUSY). `?mock` = dati finti (`js/mock.js`).
- [x] 4.3 Login GIS, schermata "non autorizzato", logout.
- [x] 4.4 Vista Giornata: partite, input, salvataggio, blocco, conto alla rovescia, navigazione tra giornate.
- [x] 4.5 Vista Classifica.
- [x] 4.6 Stati di caricamento, errore, offline, vuoto.
- [x] 4.7 👤 GitHub Pages con workflow Actions che pubblica `frontend/`.

✅ Accettazione: B da telefono fa login, salva, ritrova i pronostici dopo il refresh, non può modificarli dopo il kickoff; C bloccato; token scaduto rinnovato in modo trasparente; nickname con `<b>` mostrato come testo; layout corretto a 375px e su desktop.

## Fase 5 — Rifinitura
- [x] 5.1 PWA (manifest, icone, service worker che mette in cache solo i file statici). Icona B e pallone 1 (`design/icons.html`); SVG generati da `tools/make-icons.js`, PNG 512 resa con Edge e ridotta a 192/180/32. Dopo modifiche al frontend non serve toccare `sw.js` (prende sempre l'ultima versione online); cambiare `VERSION` solo per svuotare la cache.
- [x] 5.2 Pronostici altrui visibili dopo il kickoff.
- [x] 5.3 Storico ("la gara"): sezione **Gara** (proposta B, `design/storico.html`), azione `getHistory`. Deciso il 2026-12-20: linee dei punti cumulati per giornata (io evidenziato, tocco = evidenzia un giocatore), classifica nel tempo con i sorpassi, scheda giocatore (punti per giornata, giornate perfette, giornata migliore), filtro Apertura/Clausura/Generale. Prima i mockup: interruttore in Classifica oppure quarta sezione.
- [x] ~~5.4 Badge e statistiche~~: proposti e scartati (2026-12-20), non servono.
- [ ] 5.5 Pannello admin — RIMANDATO (2026-12-20): chi gestisce l'account Google modifica direttamente il foglio; idea da riprendere in futuro.

### Da fare alla ripresa (segnalati dall'utente il 2026-12-20)
- [x] R.1 Giornata all'apertura: l'app riapre l'ultima giornata vista (es. 23) invece della corrente. Causa probabile: `refresh()` chiede il bootstrap con `matchday` = giornata mostrata, e quella risposta viene salvata come cache di avvio. Correggere: all'avvio sempre la giornata corrente (`currentMatchday`), e il bootstrap salvato deve contenere quella.
- [x] R.2 Indicatore "Aggiornamento" in alto: animazione a scatti → rifarlo fluido (solo `opacity`/`transform`, niente cambi di layout, entrata/uscita morbide, niente lampeggi per richieste brevi).
- [x] R.3 Cambio giornata lento → precaricare in sottofondo la giornata corrente ±3 (tenute in memoria e sul telefono); al clic la giornata appare subito e si precarica la successiva nella stessa direzione. Valutare un'azione backend che restituisca più giornate in una richiesta.

### Cambio stagione (da fare prima dell'estate 2027)
- [x] **Chiudi stagione** (menu Pronostici del foglio): archivio dei pronostici nella scheda `Archivio <stagione>` (al posto della copia in Drive, che avrebbe chiesto l'accesso a tutto il Drive) + scheda `Storico` con le classifiche finali (solo chi ha giocato).
- [x] **Nuova stagione**: svuota Predictions e Matches (formule intatte), `season` + 1 in Config, calendario della nuova stagione, setup; Users, foto e Config restano.
- [x] App: scheda "Albo d'oro" in Classifica + card "Stagione finita" nella pagina della giornata (`seasonClosed`).
- [x] Provato in locale (test12, stagioni vere 2025/26 e 2026/27, 68 controlli) e su una copia del foglio vero.
- [ ] 👤 Dopo il caricamento: autorizzare il nuovo permesso (finestre di conferma del menu) eseguendo una funzione dall'editor, poi nuova versione del deployment.
- [ ] 👤 Fine maggio 2027: Chiudi stagione. Luglio 2027: Nuova stagione.

## Fase 6 — Consegna (installazione da zero sugli account del gruppo)
- [x] 6.1 👤 Account Google dedicato del gruppo + GitHub + football-data.org.
- [x] 6.2 (copia del foglio con i dati, non da zero; script copiato con esso, codice caricato con clasp) 👤 Nuovo Sheet (Impostazioni internazionali = **Stati Uniti**, fuso Europa/Roma) + script → `.clasp.json` con il nuovo Script ID → `clasp push` → Script Properties → eseguire `setup()` → compilare `Users`.
- [x] 6.3 👤 Progetto Cloud + Client ID (come 2.1) → Script Properties e `config.js`.
- [x] 6.4 👤 Deploy web app → `SCRIPT_URL` in `config.js`. Ad ogni modifica: Gestisci deployment → Nuova versione (l'URL resta uguale).
- [x] 6.5 👤 Repo pubblico + Pages (Source: GitHub Actions).
- [x] 6.6 (prove dal telefono ok, 2026-12-20) Rieseguire i criteri di accettazione delle fasi 1–4 sui nuovi account.
- [ ] 6.7 (in parte: vecchio repo privato, `stopSync()` sul vecchio foglio; restano vecchio foglio e progetto Cloud come riserva) Togliere gli accessi dello sviluppatore.

Manutenzione: nuova stagione → `season` in Config + `syncMatches()`; nuovo amico → riga in Users; togliere un amico → active = FALSE; correggere un risultato → gol in Matches + `manualOverride` = TRUE.

---

## Diario (la voce più recente in cima)

**2026-12-20 (sera)** — Cambio stagione fatto: menu **Pronostici** nel foglio con *Chiudi stagione* e *Nuova stagione* (`season.js`), con controlli che rifiutano senza toccare niente (stagione già chiusa, partite da giocare, calendario non ancora uscito). Provato in locale con le stagioni vere scaricate da football-data e su una copia del foglio vero (classifiche reali nello Storico, nuova stagione caricata). App: Albo d'oro in Classifica e card "Stagione finita" per l'estate. Badge (5.4) scartati: l'app è completa così.
**2026-12-20 (notte)** — 5.3 fatta: scelta la proposta B. Nuova sezione **Gara** nella barra in basso: gara a barre con replay giornata per giornata, andamento dei punti (★ giornate perfette), classifica nel tempo con i sorpassi, scheda del giocatore, filtro Generale/Apertura/Clausura. Backend: `getHistory` (calcolata dalla copia in cache, stessa regola del foglio; 8 test sui dati veri). Grafici SVG costruiti con le API del DOM (niente innerHTML). Provata con `?mock` a 375 px. Prossimo passo 👤: nuova versione del deployment; poi 5.4 (proposte di badge da approvare).
**2026-12-20 (sera, 2)** — Fase 6 avviata: account Google e GitHub del gruppo. Foglio copiato dal nuovo account (dati inclusi), script collegato via clasp, proprietà dello script, `setup()`, progetto Cloud e Client ID nuovi, nuovo deployment. Repo nuovo `pronosticisaccheria-code/AppPronosticiCalcio` con tutta la storia; sito `https://pronosticisaccheria-code.github.io/AppPronosticiCalcio/`. Nessun montepremi (Q-06). Prossimi passi: prove della Fase 4 sui nuovi account (6.6), `stopSync()` e accessi tolti sul vecchio (6.7); poi 5.3 storico, 5.5 admin, 5.4 badge (da approvare).
**2026-12-20 (sera)** — `testB` disattivato, `setup()` ok: non compare in classifica. Spazio pronostici portato a 5.000 righe (`setup()` aggiunge le righe, copia le formule e allarga i riferimenti della Leaderboard; 9 test). Discusso il cambio stagione (voce in Fase 6). Prossimo passo 👤: `setup()`.
**2026-12-20 (pomeriggio, 3)** — Importazione fatta dall'utente (3 pronostici di prova ripristinati, 12 nuovi, 7 dell'account di prova tolti): classifica giusta, giornata perfetta ok. Aggiunti: stella delle giornate perfette anche sul podio; utenti con `active` = FALSE nascosti dalle classifiche (colonna A della Leaderboard scritta da `setup()`), testato sul foglio di prova. Prossimo passo 👤: `active` = FALSE per l'account di prova → `setup()`.
**2026-12-20 (pomeriggio, 2)** — Il foglio online aveva pronostici modificati per prova: i dati veri sono quelli del file aggiornato. Aggiunto `backend/importer.js` (`importPreview()` / `importNow()`): sostituisce le colonne dati di Predictions con la scheda `Import` (da `sheet/Import.csv`, 1.120 pronostici, giornate 1–16), abbinando le partite per giornata e squadre. Test sui dati veri: rispetto al foglio iniziale 1.108 uguali, 12 nuovi, 0 errori. Prossimo passo 👤: importare il CSV → `importPreview()` → `importNow()` → `setup()` → nuova versione del deployment.
**2026-12-20 (pomeriggio)** — Verificato il file aggiornato dei pronostici (vecchio formato): 2 segni mancanti scritti a mano (+1 a due giocatori); il +16 di una 13ª era la regola vera del bonus. Nuova regola **giornata perfetta** (THINKING Q-15, D-22) al posto del bonus di fase: `backend/scoring.js` scrive le formule di PointsByMatchday e Leaderboard da `setup()`, `perfectMatchdayPoints` in Config, avviso ★ nella giornata, badge in classifica. Calendario: le partite recuperate fuori settimana compaiono come giorno in più dorato. Test: 11 nuovi (isPerfect), 28 controlli delle formule su un foglio di prova, vecchi test ok, frontend provato con `?mock`. Prossimo passo 👤: `clasp push` → `setup()` → nuova versione del deployment; poi conversione del file nel nuovo formato.
**2026-12-21** — R.1: `refresh()` chiede sempre la giornata corrente; l'app la segue finché l'utente non cambia giornata. R.3: azione `getMatchdays` (fino a 7 giornate), l'app precarica la giornata a schermo ±3 in una richiesta e le tiene sul telefono (`psa.mds`); cambio giornata istantaneo, aggiornamento in sottofondo se più vecchie di 60 s. R.2: indicatore "Aggiornamento" sempre nella pagina, animato solo con opacity/transform, compare dopo 0,4 s e resta almeno 0,6 s. 6 test nuovi ok, provato con `?mock`.
**2026-12-20 (notte, 2)** — Salvataggio più rapido: la copia in cache tiene la riga di ogni pronostico e la prima riga libera, `savePrediction` legge e scrive solo quella riga (rilettura completa solo se i numeri sono superati); nell'app il salvataggio è ottimistico (card aggiornata subito, "Salvataggio…" → "✓ Salvato", ripristino con messaggio se il server rifiuta). 10 test nuovi ok, provato con `?mock`, backend caricato.
**2026-12-20 (notte)** — App online su GitHub Pages e provata dal telefono. Foto Google automatica tolta (resta il caricamento manuale). PWA: icona B, pallone 1, manifest, service worker (file del sito: rete prima, cache se offline; CDN: cache; API mai in cache). Provato su localhost: service worker attivo, file in cache, nessun errore.
**2026-12-20 (sera)** — Foto profilo (la foto Google automatica è stata tolta su richiesta): dal Profilo si carica una foto (ritagliata 160×160, ~5–15 KB, salvata nella cella) o si toglie (`none`). Azioni `saveAvatar`/`getAvatars`, foto tenute sul telefono finché non cambiano. 11 test locali ok, provato con `?mock`, backend caricato.
**2026-12-20** — Stile D scelto. Frontend scritto (login, non autorizzato, errore, giornata con calendario settimanale e card, pannello pronostico, partita con pronostici di tutti, classifica con podio, profilo, offline, caricamenti, cache sul dispositivo) e provato con `?mock` nel browser a 375 px: nessun errore in console. Backend: sessione ricordata (`SESSION_SECRET`, 11 test locali ok) ed elenco `players`; caricato con `clasp push`. Workflow Pages pronto. Prossimo passo 👤: `setup()` → nuova versione del deployment → URL `/exec` in `config.js` → prova reale su localhost:5500 → commit/push + Pages.
**2026-12-19** — Prove della Fase 2 superate dall'utente (bootstrap, salvataggio e modifica, LOCKED, VALIDATION, FORBIDDEN, INVALID_TOKEN, NOT_AUTHORIZED). Tempi 1,1–4,5 s → aggiunta la cache dei dati (D-20), testata in locale e caricata. Misurato: ~1,2 s con la cache (5,8 s solo alla prima richiesta, che la ricostruisce). Fase 2 completata. Verificato anche il rinnovo della cache dopo una modifica a mano (`appTitle`).
**2026-12-19** — Bootstrap funziona (login, whitelist, giornata, blocchi, visibilità). Problema: le formule dei punti scritte da `setup()` davano `#ERROR!` perché il foglio in locale it_IT interpreta le formule scritte dal codice con `;`. Soluzione: foglio in locale Stati Uniti; `setup()` ora segnala l'errore invece di lasciarlo passare. Rieseguito: formule ok, nessun errore nel foglio.
**2026-12-19** — Fase 2 scritta e caricata con `clasp push`: router, auth, azioni, classifica letta dal foglio (D-18), regole di blocco (D-19); `setup()` collega le formule dei punti a Config. Prossimo passo 👤: `setup()` → deploy web app → email dell'account B in Users → prove con `tools/api-test.html`.
**2026-12-19** — `setup()` eseguito: schede ok, trigger creato (ogni 15 minuti). Fase 1 completata; resta da osservare nel Log la prima riga "trigger: …". Prossimo passo: Fase 2 (router, auth, azioni, deploy web app).
**2026-12-19** — `syncPreview()` e `syncNow()` eseguiti: 380 partite con ID API, orari e stemmi; 1.108 pronostici ricollegati (0 orfani); 3 risultati nuovi della 16ª (Milan-Como in corso, senza gol); classifica coerente. Bonus impostato in Config (70 segni, 20 punti). Prossimo passo 👤: `setup()`.
**2026-12-19** — Scelte della sync confermate (trigger 15 min + giro notturno; gol solo a partita finita; rinvii/annullate come Q-09). Scritti `sheets.js`, `footballData.js`, `sync.js`, `main.js`, aggiunto lo scope `script.scriptapp`; caricati con `clasp push`. Prossimo passo 👤: Config `syncEveryMinutes` = 15 → `syncPreview()` → copia di backup del foglio → `syncNow()` → controlli → `setup()`.
**2026-12-19** — `checkSetup()` eseguito dall'utente: tutto ok. Al primo avvio Google mostra l'avviso "app non verificata" (normale per uno script proprio: lo vede solo l'admin, gli amici mai). Soprannomi degli amici rimossi dai documenti (repo pubblico). D-16 accettata: la sync tiene aggiornati gli orari.
**2026-12-19** — Verificata l'API: SA nel piano gratuito, 380 partite, orari/stati/stemmi/risultati; tutte le partite del foglio trovate e 150 risultati identici. Header reale `X-Requests-Available-Minute`. Preparato il repo: `.gitignore` (esclude `sheet/` e `.clasp.json`), README, `frontend/privacy.html`, `backend/` collegato con clasp (Script ID nel `.clasp.json` locale), manifest con scope minimi, `diagnostics.js` (solo lettura) caricato con `clasp push`. Nessun commit. Prossimo passo: l'utente esegue `checkSetup()` dall'editor; poi Fase 1.2+.
**2026-12-19** — Utente GitHub `giorgioromano` → sito `https://giorgioromano.github.io/AppScommesseCalcio/`. Client ID (pubblico): `1072396755185-3rkq6s2t2i88dn0uu85j4kn58n9h3nuo.apps.googleusercontent.com` → va in `frontend/config.js`. Per pubblicare l'app Google chiede il branding completo: home page + link privacy (`privacy.html` da creare) + dominio autorizzato `giorgioromano.github.io`.
**2026-12-19** — L'utente ha caricato la v2 su Drive (Google Sheet), creato lo script collegato con la proprietà `FOOTBALL_DATA_TOKEN` e creato il repo `AppScommesseCalcio`. Date le istruzioni per Google Auth Platform + Client ID (2.1). Regola aggiunta: parametri di gioco solo in Config (DIRECTIONS).
**2026-12-19** — Confermati spareggio (punti → esatti) e manualOverride. Nuova regola: bonus segni di fase (soglia unica in Config, valori da decidere). Generato `automatico v2.xlsx` con il bonus (verificato con il motore di calcolo). Letta la documentazione di football-data (INIT §5). L'utente ha: progetto Cloud creato (Auth Platform e Client da fare), chiave API, GitHub e Git; repo e deploy ancora da fare. Prossimo passo: Fase 1.
**2026-12-19** — Analizzato il vecchio foglio: punti scritti a mano (segno 1, esatto +2) con 4 errori; regole confermate (non inserito = 0, blocco a inizio partita). Generato il foglio automatico con 9 giocatori, 380 partite, 1.108 pronostici migrati e classifiche a formule. Prossimo passo: Fase 0.3–0.5, poi Fase 1.
**2026-12-19** — Scelta l'architettura e scritta la documentazione (INIT, STEPS, DIRECTIONS, THINKING). Nessun codice. Prossimo passo: Fase 0.1–0.2.
