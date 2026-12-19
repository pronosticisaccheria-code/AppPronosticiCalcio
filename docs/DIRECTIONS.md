# DIRECTIONS — Regole per chi lavora al progetto

## Metodo
1. Inizio sessione: leggere INIT → STEPS → DIRECTIONS → THINKING, poi riassumere all'utente in 2–3 righe dove siamo.
2. Uno step alla volta; non anticipare funzionalità di fasi future.
3. Se si tocca il modello dati, l'API o il punteggio: aggiornare prima INIT, poi il codice.
4. Le scelte non banali vanno in THINKING (PROPOSTA se serve conferma); i dubbi diventano domande in THINKING. Non inventare regole di gioco.
5. Fine sessione: spuntare gli step e aggiungere una voce al Diario in STEPS.
6. Lingua: documentazione e interfaccia in italiano; codice e identificatori in inglese.

## Sicurezza (non derogabile)
- Nessun segreto nel codice o nel repo: chiavi e Client ID lato backend → Script Properties. `SCRIPT_URL` e `GOOGLE_CLIENT_ID` in `frontend/config.js` (sono pubblici).
- Ogni controllo sta nel **backend**: identità, whitelist, blocco al kickoff, visibilità dei pronostici altrui, ruolo admin. Il frontend si limita a riflettere lo stato.
- Validare sempre il payload. Mai loggare token o chiavi.
- Mai `innerHTML` con dati inseriti dagli utenti (rischio XSS).
- Gli amici danno solo i permessi `openid email profile`; il foglio non si condivide con loro.

## Backend (Apps Script)
- Runtime V8. Lo scope è globale e condiviso tra i file: un oggetto namespace per file (es. `Auth`, `Sheets`, `Sync`, `Scoring`).
- Un file per responsabilità: router, auth, sheets, matches, predictions, scoring, sync, setup.
- Letture/scritture in blocco (`getValues`/`setValues`), mai cella per cella in un ciclo.
- `LockService` su ogni scrittura con controllo-poi-scrittura (timeout breve → `BUSY`); `CacheService` per i token e la classifica.
- Date sempre in UTC (`toISOString()`). `setup()` e i trigger devono essere idempotenti.
- Scope OAuth minimi dichiarati in `appsscript.json`.
- **Parametri di gioco mai scritti nel codice**: punti, bonus, fasi, blocco, stagione si leggono da `Config`/`Phases` (con cache breve), così l'admin li cambia dal Google Sheet senza toccare il codice. Una nuova *regola* (non un nuovo valore) richiede invece una modifica al codice + nuova versione del deployment, e va aggiunta anche in `Config` come parametro quando possibile.
- La logica dei punti sta in un solo modulo puro; nessuna logica affidata alle formule del foglio.

## Frontend
- Statico, nessuna build obbligatoria, librerie da CDN con versione fissata.
- Mobile-first (si parte da 375px). Un unico client API.
- I blocchi si decidono sul `locked` restituito dal server; il conto alla rovescia usa `serverTimeUtc` per correggere lo scarto dell'orologio.
- Orari in Europe/Rome con `Intl.DateTimeFormat`. Accessibilità di base: etichette, contrasto, focus visibile.
- Interfaccia curata: stemmi, stati chiari (aperta / bloccata / in corso / finita), conferma immediata al salvataggio.

## Stile
Codice semplice e leggibile, funzioni brevi, nomi espliciti, commenti solo per spiegare il "perché". Niente dipendenze superflue, niente codice morto. Niente server, database esterni o servizi a pagamento.
