# THINKING — Decisioni e domande aperte

Le decisioni non si cancellano: se una cambia, se ne aggiunge una nuova con "Sostituisce D-xx". Stati: ACCETTATA / PROPOSTA (da confermare con l'utente).

## Decisioni
| ID | Decisione | Perché | Stato |
|---|---|---|---|
| D-01 | Frontend statico su GitHub Pages + Apps Script ("Esegui come me") come API JSON | Il foglio resta privato (nessuno può barare o sbirciare), niente avviso "app non verificata" per gli amici, PWA possibile. Scartati: tutto in HtmlService (gli amici devono poter modificare il foglio, iframe lento) e Firebase/Supabase (l'utente vuole il foglio) | ACCETTATA |
| D-02 | Identità tramite ID token di Google Identity Services verificato dal backend | In "Esegui come me" `Session.getActiveUser()` è vuoto per gli account Gmail. Il token dura ~1h: il frontend lo rinnova in silenzio | ACCETTATA |
| D-03 | Autorizzazione con la scheda `Users` | Il foglio è privato, quindi non si possono usare gli editor del file; permette nickname, ruolo e flag attivo | ACCETTATA |
| D-04 | Risultati aggiornati da un trigger a tempo | Gratuito, funziona senza utenti online, la chiave resta lato server | ACCETTATA |
| D-05 | football-data.org v4 come fonte dati | Il piano gratuito include la Serie A; API-Football gratis non copre la stagione corrente. Chiamata solo dal backend (nessun problema CORS) | ACCETTATA |
| D-06 | Codice Apps Script nel repo, caricato con `clasp` | Versionamento e reinstallazione rapida su un altro account | ACCETTATA |
| D-07 | Sempre POST `text/plain` con JSON, token nel corpo | Apps Script non risponde al preflight CORS | ACCETTATA |
| D-08 | Frontend in `frontend/`, pubblicato con GitHub Actions (`.github/workflows/pages.yml`) | Pages "da branch" serve solo la root o `/docs`, che è riservata alla documentazione | ACCETTATA |
| D-09 | UI: Alpine.js 3.17.6 da CDN (versione fissata) + CSS proprio (stile D), JS in moduli ES, nessuna build. Niente Pico/Tailwind | Leggero, dichiarativo, `x-text` evita l'XSS; lo stile D è già scritto in CSS | ACCETTATA |
| D-10 | Orari in ISO UTC nel foglio, mostrati in Europe/Rome | Nessuna ambiguità di fuso orario | ACCETTATA |
| D-11 | Pronostici altrui filtrati lato server fino al kickoff | Il filtro lato client si aggira facilmente | ACCETTATA |
| D-12 | Pronostici legati a `userId` stabile, non all'email | Le email degli amici non sono ancora note e possono cambiare; lo storico importato resta valido | ACCETTATA |
| D-13 | Fasi Apertura/Clausura nella scheda `Phases`, con classifiche separate + Generale | Il vecchio foglio ha due totali separati per metà stagione | ACCETTATA |
| D-14 | Gol salvati in due colonne numeriche (mai "2-1" come testo) | Excel/Sheets trasformavano "2-1" in date (81 risultati su 168 nel vecchio foglio) | ACCETTATA |
| D-16 | Orari: la sync aggiorna `kickoffUtc` a ogni giro, quindi appena l'API passa una partita da SCHEDULED a TIMED il foglio ha l'orario vero. Solo finché l'orario non è ufficiale (SCHEDULED, `utcDate` provvisorio a mezzanotte UTC) il blocco usa quella data provvisoria | L'API stessa non conosce l'orario prima dell'annuncio della Lega; gli annunci arrivano settimane prima, quindi in pratica il blocco avviene sempre all'orario vero | ACCETTATA |
| D-17 | La cartella `sheet/` e i file Excel non vanno mai nel repo (pubblico) | Contengono i dati reali del gruppo | ACCETTATA |
| D-18 | Punti e classifiche calcolati **dalle formule del foglio** (Predictions G–M, Leaderboard); il backend legge i valori già calcolati. Le formule leggono i parametri da `Config`/`Phases` (`setup()` corregge le formule dei punti di Predictions) | Una sola fonte: l'admin vede nel foglio esattamente ciò che vedono gli amici; niente doppio calcolo che possa divergere. Sostituisce il "modulo di punteggio puro" previsto in Fase 3 | ACCETTATA |
| D-19 | Blocco del pronostico (server): bloccata se lo stato è IN_PLAY, PAUSED, FINISHED, AWARDED, SUSPENDED o CANCELLED, oppure se `ora ≥ kickoffUtc − lockMinutesBeforeKickoff`; POSTPONED = aperta. Giornata corrente = la più bassa con partite non concluse (escluse rinviate e annullate) | Q-09; l'ora è sempre quella del server | ACCETTATA |
| D-20 | Copia dei dati in CacheService (`store.js`): le richieste non leggono il foglio. `savePrediction` corregge la copia; sync, `setup()` e le modifiche a mano (`onEdit`) la invalidano; scade comunque dopo 30 min. `lastLoginAt` scritto dopo le letture, al massimo ogni 6 h | Ogni lettura del foglio costava 1–3 s; resta ~1 s fisso di Apps Script | ACCETTATA |
| D-21 | "Ricorda questo dispositivo": dopo il primo login Google il backend rilascia un token di sessione proprio (firmato HMAC-SHA256 con `SESSION_SECRET` nelle Script Properties, contiene userId e scadenza ~60 giorni, rinnovato in automatico). Il frontend lo salva nel dispositivo; whitelist e `active` controllati a ogni richiesta; cambiare `SESSION_SECRET` disconnette tutti. Il frontend mostra subito gli ultimi dati salvati e aggiorna in sottofondo | Evita il login a ogni apertura (il token Google dura 1 h) e salta la verifica con Google. Da fare in Fase 4 | ACCETTATA |
| D-22 | Giornata perfetta: i punti per giornata stanno in `PointsByMatchday` (C..AF punti, AG partite valide, AH da giocare, AJ..BM flag 1/0); la Leaderboard somma quelle colonne per fase e il Bonus conta le giornate perfette; chi ha `active` = FALSE è nascosto dalle classifiche (oltre a non poter accedere), senza cancellare righe. Formule generate da `backend/scoring.js` e scritte da `setup()`; l'app calcola lo stesso flag (`Views.isPerfect`) per mostrare l'avviso nella giornata | Q-15. La regola resta nel foglio come gli altri punteggi (D-18); il valore in Config | ACCETTATA |
| D-15 | Storico migrato con matchId provvisori (`giornata*100+n`), rimappati sugli ID API alla prima sync | Il vecchio foglio non ha ID né orari | ACCETTATA |

## Domande aperte per l'utente
| ID | Domanda | Blocca | Stato |
|---|---|---|---|
| Q-01 | Che tipo di pronostico? | Modello dati, API, punteggio | RISPOSTA: risultato esatto; segno = 1 pt, esatto = +2 |
| Q-02 | Si pronosticano tutte le partite della giornata? | 2.4 | RISPOSTA: sì, tutte e 10 |
| Q-03 | Vecchio foglio | 0.1 | RISPOSTA: `sheet/Pronostici Serie A 2026-2027.xlsx` |
| Q-04 | Quando si blocca il pronostico? | 2.4 | RISPOSTA: all'inizio della singola partita; non inserito = 0 |
| Q-05 | Importare lo storico? | 6 | RISPOSTA: sì, già migrato nel foglio automatico |
| Q-06 | Ci sono soldi o premi da tracciare? | 5 | RISPOSTA (2026-12-20): no, nessun montepremi, solo gloria |
| Q-07 | Classifiche | 3.3 | RISPOSTA: Apertura, Clausura e Generale (eventuali classifiche di giornata: da chiedere) |
| Q-10 | Un giocatore compariva con due nomi diversi nel vecchio foglio (colonne vs totali): stessa persona? | Users | RISPOSTA: stessa persona, migrato con il nome delle colonne (nickname modificabile in Users) |
| Q-11 | Spareggio in classifica: punti, poi numero di esatti? | 3.3 | RISPOSTA: sì, punti → esatti → ordine di Users |
| Q-12 | Sassuolo–Lazio (giornata 9) risulta 2-6 nel vecchio foglio: è corretto? Un pronostico scritto "2.2" (Fiorentina–Torino) interpretato come 2-2 | Dati storici | RISPOSTA: 2-6 corretto (il giocatore che aveva pronosticato la vittoria in trasferta prende il punto del segno); "2.2" = 2-2 confermato |
| Q-08 | Stile grafico preferito (colori, tema scuro)? | 4.1 | RISPOSTA: versione D di `design/preview.html` (`design/screens/stile-d.png`): struttura e font (Poppins) di A, nero `#040705` e superfici di B, verde campo `#2fbf5b`, campo stilizzato sempre sullo sfondo, glass leggero, animazioni fluide |
| Q-09 | Rinvio di una partita: il pronostico resta valido o si riapre? | Punteggio | RISPOSTA: rinviata → pronostico valido, il blocco segue il nuovo orario (POSTPONED senza nuova data = aperta); annullata → gol vuoti, 0 punti a tutti; a tavolino → risultato API o manualOverride. Gol scritti solo a partita finita, niente live |
| Q-13 | Bonus segni di fase: quante soglie, quanti segni giusti per ciascuna, quanti punti? Si contano anche gli esatti come segni? Conta nella classifica di fase e nella Generale? Si assegna a fine fase o appena raggiunto? | Punteggio, foglio | SUPERATA da Q-15 |
| Q-14 | Valori del bonus: quanti segni giusti per la soglia e quanti punti? | Config | SUPERATA da Q-15 (il bonus di fase non era la regola del gruppo) |
| Q-15 | Regola vera del bonus | Punteggio | RISPOSTA (2026-12-20): giornata con tutti i segni giusti = 30 punti fissi, esatti non sommati; annullate escluse; rinviate nella loro giornata, in sospeso fino al recupero (nel frattempo punti normali); pronostico mancante = sbagliato; pronostico della rinviata modificabile fino al recupero; 30 configurabile |

Quando una domanda riceve risposta: scrivere qui la risposta (`RISPOSTA: ...`) e aggiornare INIT.
