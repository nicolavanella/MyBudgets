# Changelog

Formato basato su [Keep a Changelog](https://keepachangelog.com/it/1.1.0/), versionamento [semantico](https://semver.org/lang/it/).

## [0.12.0] — 2026-12-15

### Aggiunto
- **Impostazioni → Database** (F46), al posto di «Database MySQL»: elenco di tutte le tabelle con il numero di elementi e pulsante **Reset**, che ricrea il database da zero (copia del file, conferma digitando RESET, schema nuovo, dati di default; poi si riparte dalla registrazione). Solo amministratori.
- **Impostazioni → Info** completa (F49): icona, nome, versione, descrizione, «Creato da» (`Nome`, da sostituire in `src/shared/appMeta.ts`), tecnologie usate con le versioni, licenza (link al testo del nuovo file `LICENSE`), utente e database.
- File **LICENSE** (segnaposto da sostituire).
- Nuove chiamate `getFirstEntryYear`, `getDatabaseOverview`, `resetDatabase`; `appInfo` riporta anche le versioni di Electron, Chromium, Node.js e SQLite.

### Modificato
- **Filtro Anno** (F47): parte dal primo anno in cui l'utente ha una voce (prima: 10 anni fa) e arriva a un anno nel futuro; test aggiornati.
- `package.json`: licenza `SEE LICENSE IN LICENSE`, autore `Nome`.

### Rimosso
- **MySQL** (F48): importazione da MySQL e relativa scheda, `MysqlDatabase`, `mysqlImporter`, dipendenza `mysql2`, test e documentazione. I dati si importano da CSV.

### Motivazioni
- Semplificare l'app (un solo database), dare agli amministratori una vista sul database e la possibilità di ripartire da zero, e far partire i filtri dagli anni che contano davvero.

### Impatto
- Nessuna migrazione del database. Chi usava l'importazione da MySQL deve passare dai CSV. Il Reset è distruttivo (protetto da conferma e copia del file).
- **Prossimo passo** (0.13.0): identificativi UUID al posto degli id numerici, riordino delle colonne con `createdAt`/`modifiedAt` in fondo e strumento temporaneo di mappatura degli identificativi.

## [0.11.1] — 2026-12-14

### Sicurezza
- **Dipendenze**: `npm audit fix` ha eliminato la vulnerabilità **critica** (`cross-spawn`) e aggiornato le dipendenze entro gli intervalli già dichiarati: Electron 45.2.3 → 45.7.0, better-sqlite3 13.0.3 → 13.2.0, mysql2 3.24.6 → 3.26.6, vite 8.4.3, vitest 5.1.2, Playwright 1.66.0, chart.js 4.6.3 e altri. **Le dipendenze dell'app (quelle che finiscono nell'installer) non hanno vulnerabilità note** (`npm run audit:prod`: 0).
- Restano 12 avvisi (11 moderati, 1 alto: `tar`, `glob`, `minimatch` e simili) **solo nella catena di electron-builder**, usata per costruire gli installer e non inclusa nell'app: dipendono da pacchetti interni di electron-builder, che è già alla versione più recente, e correggerli forzando versioni nuove romperebbe la creazione degli installer. Da riesaminare ad ogni aggiornamento di electron-builder.
- **Electron**: la finestra non può più aprire nuove finestre né navigare fuori dalla pagina dell'app, e rifiuta ogni richiesta di permessi del browser (fotocamera, posizione…). Già attivi: `contextIsolation`, `sandbox`, nessun `nodeIntegration`, Content-Security-Policy.
- La pipeline (`build.yml`) esegue `npm run audit:prod` e si ferma se le dipendenze dell'app hanno vulnerabilità moderate o superiori.

### Modificato (pulizia, nessun cambiamento visibile)
- `round2` e `round8` erano ripetute 14 volte: ora c'è una sola versione in `src/shared/math.ts`, con test.
- Rimossi simboli mai usati (`ApiMethod`, `ENTITY_KEYS`, `ColumnSection`, `IMPORT_TABLE_NAMES`) e resi interni 17 valori e funzioni esportati senza motivo.
- Commenti ripuliti (riferimenti di versione e testo orfano).

### Motivazioni
- Chiudere le vulnerabilità note, portare Electron all'ultima versione di sicurezza e togliere codice duplicato o inutilizzato.

### Impatto
- Nessun cambiamento di funzioni o di dati. L'aggiornamento di Electron e di better-sqlite3 è stato verificato con l'intera suite di test (unitari, integrazione, end-to-end).

## [0.11.0] — 2026-12-13

### Aggiunto
- **Anagrafiche: Valute e app_settings** (F41), nell'ordine Gruppi di categorie, Categorie, currency, Pagatori, app_settings. Valute: nuova, modifica (il codice non cambia), eliminazione rifiutata se in uso. app_settings (solo amministratori): modifica del valore ed eliminazione delle righe.
- **Colonne nascoste di default in `app_settings`** (F42): una riga `columns.default:<sezione>` per ogni sezione, modificabile da Anagrafiche con le caselle; vale per chi non ha ancora scelto. Il predefinito delle Entrate (Note e Tag) passa dal codice al database.
- **Grafici in Investimenti** (F44): torta per nome o per conto e barre per anno (investito nell'anno e totale con gli anni precedenti), pronti ad accogliere in futuro i guadagni.
- **Conti: ricerca e menu Colonne** (F45).
- Migrazione 9. Nuovi test: valute, app_settings, predefiniti colonne, migrazione, grafici Investimenti, ricerca Conti ed end-to-end.

### Modificato
- **Recap**: le righe partono dall'anno più recente (il grafico resta cronologico).
- La ricerca vale anche per l'esportazione CSV dei conti.

### Rimosso
- Le tabelle **`transaction` e `transactionentry`** (mai usate dall'app) sono eliminate dal database e dagli elenchi di esportazione/importazione (F43): le tabelle esportabili passano da 19 a 17.

### Motivazioni
- Rendere configurabili dall'applicazione valute e impostazioni, tenere il database senza tabelle inutilizzate e completare i grafici e la ricerca nelle sezioni che mancavano.

### Impatto
- Migrazione automatica all'avvio (versione 9): le due tabelle rimosse non contenevano dati usati dall'app; i predefiniti delle colonne non sovrascrivono righe già presenti. I CSV esportati con versioni precedenti restano importabili (i file `transaction.csv` e `transactionentry.csv` sono ignorati). Le righe del Recap cambiano ordine.

## [0.10.0] — 2026-12-12

### Aggiunto
- **Sezione Analisi** (F37), dopo Anagrafiche: casella per query SQL di sola lettura, tabella dei risultati, **Esporta CSV**, **Salva query** e **Carica query** (tabella `saved_query`). La query vede tutto il database, anche i dati degli altri utenti: scelta esplicita.
- **Grafici in Risparmi** (F38): torta per nome o per conto e barre a coppie per anno (risparmiato nell'anno e totale con gli anni precedenti).
- **Tipologie dei conti** (F39): per ogni conto, Entrate/Spese/Risparmi/Investimenti come *Non usato / Usato / Predefinito*; nei form «Nuova voce» compaiono solo i conti della tipologia. Colonna **Tipologie** nella tabella Conti.
- Migrazione 8: colonne `useFor…` dei conti e tabella `saved_query`. Il database in CSV passa da 18 a 19 tabelle.
- Nuovi test: Analisi (sola lettura, limite righe, query salvate), grafici Risparmi, tipologie dei conti ed end-to-end delle nuove funzioni.

### Modificato
- **Impostazioni a schede** (F40): Info, Backup automatico, Esporta/Importa database (CSV), Database MySQL.
- Nel form del Conto i quattro predefiniti sono ora la sezione Tipologia (menu a tre stati).

### Motivazioni
- Esplorare i propri dati con query, vedere l'andamento dei risparmi e tenere i menu dei conti ordinati per tipo di voce; impostazioni più ordinate.

### Impatto
- Migrazione automatica all'avvio (versione 8): i conti esistenti restano usabili per tutte le tipologie e nulla sparisce dai form. Esportazioni/importazioni CSV e MySQL precedenti restano compatibili. **Attenzione**: la sezione Analisi consente a ogni utente di leggere anche i dati altrui e la tabella `user` (con gli hash delle password).

## [0.9.0] — 2026-12-11

### Aggiunto
- **Menu «Colonne»** (F35) dopo la barra di ricerca di Entrate, Spese, Risparmi, Investimenti, ETF e Crypto: mostra o nasconde le colonne; scelta salvata per utente. Nelle Entrate sono nascoste di default **Note** e **Tag**.
- **Conto predefinito anche per Risparmi e Investimenti** (F32): due nuove caselle nel form del Conto (migrazione 7); i nuovi risparmi e investimenti partono dal conto indicato.
- **Grafici nella pagina Crypto** (F34): barre investito/valore e torta per crypto o per tag.
- **Crypto nel Recap e nel Patrimonio** (F36): colonne Crypto e Crypto % nel Recap, profitti delle posizioni aperte inclusi in Profitti e nel Patrimonio; il campo Crypto della pagina Patrimonio si precompila col valore attuale.
- Nuovi test: preferenze colonne, flag dei conti, grafici Crypto, Recap con crypto, tabelle a colonne configurabili ed end-to-end delle nuove funzioni.

### Modificato
- I **grafici ETF** passano sotto la tabella «Operazioni ETF».
- La **tabella Conti** non mostra più IBAN, BIC/SWIFT e i flag «predefinito» (restano nel form e nell'esportazione CSV).
- Le tabelle di ETF e Crypto usano un componente a colonne configurabili; i grafici ETF e Crypto condividono lo stesso componente.

### Motivazioni
- Tabelle più leggibili e personalizzabili, inserimenti più rapidi anche per risparmi e investimenti, e un quadro del patrimonio che comprende le crypto.

### Impatto
- Migrazione automatica all'avvio (versione 7): nessun dato cambia e i nuovi flag partono a zero. Il **Recap cambia**: Patrimonio e Profitti comprendono ora le crypto (nessun cambiamento per chi non ha operazioni crypto). Le Entrate mostrano di default meno colonne (Note e Tag), recuperabili dal menu «Colonne». Export/import CSV e MySQL precedenti restano compatibili.

## [0.8.0] — 2026-12-10

### Aggiunto
- **Completamento automatico in Nuova/Modifica spesa e entrata** (F31): Nome e Descrizione propongono le voci già usate; scrivendo o scegliendo un nome già noto, nei nuovi inserimenti si propongono la **categoria più usata** con quel nome e la descrizione dell'ultima voce (solo nei campi non scelti a mano e solo se la categoria è adatta al tipo).
- **Conto predefinito** per le nuove entrate e per le nuove spese (F32), indipendenti: due caselle nel form del Conto, ✓ nell'elenco e nell'esportazione CSV; un solo conto per tipo e per utente.
- **Grafici nella pagina ETF** (F33): barre con investito e valore attuale per ogni posizione; torta con la distribuzione del valore per tag (con più tag il valore si divide in parti uguali).
- **Sezione Crypto** (F34), dopo ETF nel sottomenu Investimenti: tabelle Posizioni e Operazioni, nuova operazione, esportazione CSV e **Aggiorna prezzi** da Yahoo Finance (ticker `SIMBOLO-EUR`, solo quotazioni in euro). Nuove tabelle `crypto` e `crypto_price`.
- Migrazione 6: colonne `account.isDefaultIncome`/`isDefaultExpense`, tabelle `crypto` e `crypto_price`. Il database in CSV passa da 16 a 18 tabelle.
- Nuovi test: suggerimenti, conti predefiniti, migrazione, dati dei grafici, Crypto (calcoli, validazione, prezzi con Yahoo simulato, esportazione/importazione) ed end-to-end delle quattro funzioni.

### Modificato
- La finestra «Aggiorna prezzi» è ora un componente unico usato da ETF e Crypto (stessi comportamento e identificativi di test).
- Quantità crypto fino a 8 decimali (gli ETF restano a 6).

### Corretto
- Il filtro **Anno** partiva da 15 anni fa invece dei 10 previsti da F26 (un test lo segnalava già).

### Motivazioni
- Velocizzare l'inserimento di spese ed entrate ripetitive, dare ai grafici ETF un colpo d'occhio su rendimento e composizione, e tracciare le crypto con gli stessi meccanismi già collaudati per gli ETF.

### Impatto
- Migrazione automatica all'avvio (versione 6): i dati esistenti non cambiano e i conti restano senza predefinito. Esportazioni/importazioni CSV e importazione da MySQL di versioni precedenti restano compatibili (i flag mancanti valgono 0). Le crypto non entrano nei totali di Dashboard e Recap.

## [0.7.1] — 2026-12-07

### Modificato
- **Compilazione dell'interfaccia**: React e Chart.js sono ora in file separati (`vendor-react`, `vendor-chart`) invece di un unico file da 516 kB. Scompare l'avviso di Vite «Some chunks are larger than 500 kB after minification». Nessun cambiamento di comportamento.

### Aggiunto
- Test che controlla che la compilazione non produca l'avviso, che nessun file superi i 500 kB e che la pagina carichi i file con percorsi relativi (necessario per aprirla da disco in Electron). Verificato anche sull'app impacchettata.

### Motivazioni
- Eliminare il messaggio senza nasconderlo (non si è alzato il limite) e senza introdurre il caricamento a richiesta delle pagine, che per un'app locale aggiungerebbe solo stati di attesa.

### Impatto
- Nessuna migrazione e nessun cambiamento visibile. La cartella `dist/renderer/assets` contiene tre file JS invece di uno.

## [0.7.0] — 2026-12-01

Sezione ETF (passo 1): replica dei meccanismi dell'app PHP, con le operazioni per utente.

### Aggiunto
- **Pagina ETF** (F29), dal sottomenu «Investimenti ▾ → ETF»: recap (Num ETF, Quantità, Capitale investito, Valore attuale), tabella delle posizioni (ISIN / Strumento, Q.tà, Broker, Tags, Investito, Valore, Prezzo e Data quotazione, P/L), operazioni con switch tra elenco e vista raggruppata (operazioni espandibili), pulsanti «Nuova operazione», «Aggiorna prezzi» ed «Esporta CSV», filtro Data (predefinito Tutto) e barra di ricerca.
- **Aggiorna prezzi**: anteprima da Yahoo Finance con ticker, prezzo e data modificabili, esito per ogni ETF, «Riprova con questi ticker», salvataggio selettivo e inserimento manuale. Il ticker si salva in `etf_price.symbol`; per 9 ISIN c'è un suggerimento iniziale (dai ticker di `updateEtfPrices.php`).
- Inserimento, modifica ed eliminazione delle operazioni, con totali calcolati nel processo principale e validazione dell'ISIN.
- **Sottomenu di navigazione** accessibile da tastiera (frecce, Invio, Esc).
- Esportazione CSV delle operazioni o dei gruppi (secondo la vista), con filtro e ricerca.
- Migrazione n. 5 dello schema e 79 nuovi test unitari/integrazione e 13 nuovi scenari end-to-end (inclusi un server Yahoo finto e l'aggiornamento da un database della 0.6.0).

### Modificato
- **Le operazioni ETF appartengono a un utente** (`etf.userID`): ognuno vede e modifica solo le proprie. Le esistenti vanno all'utente 3 (o al primo amministratore / primo utente).
- `etf_price`: prezzo e data diventano facoltativi, così si può salvare il ticker prima della prima quotazione.
- Importazioni da MySQL e da CSV: le operazioni ETF senza `userID` vanno all'utente che importa (se presente), altrimenti all'utente 3, altrimenti al primo utente.
- Esportazione/importazione del database: 16 tabelle (senza `etf_prices`).
- **Vendite**: riducono quantità e investito (come etf.php). Il totale di una vendita è importo − commissione (netto incassato); nel PHP la commissione si sommava.
- La colonna delle azioni delle tabelle larghe resta visibile a destra durante lo scorrimento orizzontale.

### Rimosso
- La tabella duplicata **`etf_prices`** (e i suoi dati): fa fede `etf_price`.

### Motivazioni
- Le tre pagine PHP avevano regole diverse (vendite ignorate o sottratte, due tabelle prezzi, mappe di ticker discordanti): una sola pagina con regole esplicite e testate.
- Con più utenti le operazioni ETF non devono essere condivise.
- Il ticker nel database permette di aggiungere nuovi ETF senza modificare il codice.

### Impatto
- **Migrazione automatica** al primo avvio: se avevi dati ETF restano all'utente 3; le quotazioni di `etf_prices` non si recuperano (usa «Aggiorna prezzi»).
- I valori dei gruppi con vendite possono differire da `etf2.php`, che le ignorava.
- Il programma contatta Yahoo Finance solo quando clicchi «Aggiorna prezzi»; il servizio non è ufficiale e può non rispondere (i prezzi si possono inserire a mano).
- Non incluso (passo 2, da analizzare insieme): costo medio con profitti realizzati, conversione di valuta, storico prezzi, riordino delle tabelle, pagina «live» di etf3.php.

## [0.6.0] — 2026-11-13

Colori dai gruppi, ricerca, mesi della media, ordine per id e nuovo Recap.

### Aggiunto
- **Ricerca** (F26) in Spese, Entrate, Risparmi e Investimenti, dopo i filtri Mese/Anno: nome, descrizione, categoria, data, conto e tag (tag solo in Spese ed Entrate). Più parole in AND, senza distinguere maiuscole e accenti; la data si cerca come appare o in formato ISO. Aggiorna tabella, totale, riepiloghi e grafici; con pulsante «✕», tasto Esc e conteggio dei risultati.
- **Mesi della media** nelle tabelle «Per categoria» e «Per priorità» di Spese ed Entrate (come nel PHP).
- **Colonna Profitti** nel Recap (`currentValue − investedAmount`).
- Validazione del colore dei gruppi (`#RRGGBB`) e anteprima del colore nell'elenco dei gruppi.
- 32 nuovi test unitari/integrazione e 13 nuovi scenari end-to-end.

### Modificato
- **Colori dei grafici dai gruppi di categorie** (F27): Home e Recap usano il colore del gruppo di ogni tipo; Spese per categoria usa il colore del gruppo di ogni categoria con un rosso più scuro per le «extra» (e legenda Principali/Extra); Entrate per anno usa sfumature del colore del gruppo.
- **Ordine per id** delle categorie in «Per categoria» (prima per importo), in Anagrafiche e nei menu dei form; anche i gruppi in Anagrafiche e nei menu.
- **Recap**: Investimenti = `investedAmount` (prima `currentValue`); Patrimonio = Risparmi + Investimenti + Profitti; «Inv. %» sull'investito.
- Il filtro Anno mostra 10 anni indietro (prima 5).
- L'esportazione CSV con una ricerca attiva contiene solo le righe trovate.

### Risolto
- L'incoerenza storica tra Home (somma di `investedAmount`) e Recap (somma di `currentValue`).

### Motivazioni
- I colori dei gruppi sono già nei dati: usarli rende i grafici coerenti con le categorie e modificabili senza toccare il codice.
- Ordine per id: è l'ordine «naturale» definito in Anagrafiche, uguale in tutta l'app.
- Con una ricerca la media usa i mesi del periodo per restare confrontabile con quella del totale.

### Impatto
- **Nessuna migrazione dei dati** da 0.5.0.
- Cambia l'ordine con cui compaiono le categorie (per id) e i colori dei grafici. Nel Recap cambiano i valori della colonna Investimenti (ora l'investito) e di Patrimonio e Inv. %: diverse rispetto a prima per gli investimenti il cui valore attuale differisce dall'investito.
- Gruppi senza colore o «Generici» senza colore usano un colore predefinito del tipo o un grigio neutro.
- Non incluso: ricerca per altri campi (es. note, fonte, importo), ricerca nelle altre pagine.

## [0.5.0] — 2026-11-11

Profilo utente, backup automatico e permessi di amministratore.

### Aggiunto
- **Profilo utente** (F24): cliccando il nome utente nell'intestazione si modificano nome utente, nome completo ed email e si cambia la password (con la password attuale). Dopo il cambio password le sessioni «Resta connesso» dell'utente vengono chiuse.
- **Backup automatico** (F23) in Impostazioni: cartella di backup, casella per attivarlo/disattivarlo, «Esegui backup adesso», stato dell'ultimo backup ed elenco. Alla chiusura dell'app, se attivo, salva una copia completa e verificata del database; si conservano al massimo 10 backup (poi il più vecchio viene sostituito) e la rotazione tocca solo i file con il nome dei backup.
- **Permessi di amministratore** (F25) per le funzioni sull'intero database: esporta/importa database, importazione da MySQL e backup. Se non esiste alcun amministratore restano aperte a tutti.
- 46 nuovi test unitari/integrazione e 11 nuovi scenari end-to-end (profilo, cambio password, permessi, backup con chiusura reale dell'app, rotazione, cartella sparita).

### Modificato
- **«Resta connesso» usa le API non deprecate di Electron** (`safeStorage.isAsyncEncryptionAvailable`, `encryptStringAsync`, `decryptStringAsync`): risolto l'avviso «isEncryptionAvailable is deprecated». Nessun cambiamento per l'utente.
- Il nome utente nell'intestazione è ora un collegamento al profilo.
- La chiusura dell'app attende (al massimo 30 secondi) l'eventuale backup prima di chiudere il database.

### Corretto
- **Sicurezza multi-utente:** esporta/importa database e importa da MySQL erano usabili da qualsiasi utente connesso (lettura delle password cifrate e sostituzione dei dati di tutti): ora sono riservati agli amministratori.

### Motivazioni
- Copia del file SQLite tramite la sua API di backup: coerente anche con l'app in uso, completa (tutti gli utenti) e ripristinabile sostituendo un solo file.
- Rotazione basata sul nome del file: non si cancella mai nulla che non sia un backup creato dall'app.
- Le funzioni che toccano i dati di tutti non devono essere alla portata di ogni utente.

### Impatto
- **Nessuna migrazione dei dati** da 0.4.0. Il backup resta spento finché non si imposta la cartella.
- Gli utenti non amministratori non vedono più le sezioni backup, esporta/importa database e MySQL (e le relative chiamate sono rifiutate).
- I backup contengono tutti i dati e le password cifrate, **non cifrati**: custodirli con cura. Non esiste ancora il ripristino dall'interfaccia (si sostituisce il file del database con l'app chiusa).
- Il backup non parte se l'app viene terminata di forza, va in crash o il computer si spegne bruscamente.
- Non incluso: gestione dei ruoli (promuovere/declassare), cifratura dei backup, ripristino dall'interfaccia, avatar, recupero password.

## [0.4.0] — 2026-11-10

Accesso e registrazione, dati di default e installer per Windows, macOS e Linux.

### Aggiunto
- **Pagine di accesso e registrazione** (F20): registrazione con validazione immediata, accesso con nome utente o email, «Resta connesso» facoltativo, logout nell'intestazione, «Imposta password» per gli account esistenti senza password. Password con `scrypt`, errore di accesso generico, rallentamento dopo 5 tentativi falliti. Il processo principale rifiuta **qualsiasi** chiamata ai dati (e le finestre di file) senza utente connesso.
- **Dati di default al primo avvio** (F21): 4 valute, 4 gruppi e 29 categorie dai CSV in `resources/defaults`, caricati una sola volta e mai sopra a dati già presenti.
- **Build e installer** (F22) con electron-builder: installer **NSIS** per Windows, `.dmg` per macOS (x64 e arm64), `AppImage` e `.deb` per Linux. Comandi `dist:win`, `dist:mac`, `dist:linux`, `pack`; flusso GitHub Actions su tre sistemi con Release automatica sui tag `v*`; icona provvisoria; prova di fumo sull'app impacchettata (`test:packaged`).
- Migrazione n. 4: tabelle `app_settings` e `auth_session`.
- 55 nuovi test unitari/integrazione e 10 nuovi scenari end-to-end (accesso, registrazione, separazione tra utenti, account esistenti, default).

### Modificato
- L'utente corrente non è più fisso (3) ma quello connesso (F11). `MYBUDGETS_USER_ID` resta solo come accesso automatico per sviluppo e test; `config.json` non è più letto.
- Le valute seminate prima senza tasso vengono aggiornate con i dati del file di default (nomi in inglese per GBP e USD, tassi inclusi).
- Dopo un'importazione che elimina l'utente connesso si torna alla pagina di accesso.
- `react`, `react-dom` e `chart.js` passano tra le dipendenze di sviluppo (sono già incluse nell'interfaccia compilata): a runtime serve solo `better-sqlite3`.

### Motivazioni
- Una vera separazione dei dati per utente richiede un accesso reale, non solo pagine di facciata.
- Default come file CSV: modificabili senza toccare il codice e nello stesso formato dell'importazione.
- electron-builder è lo strumento che supporta NSIS; i binari SQLite precompilati evitano ricompilazioni per ogni sistema.

### Impatto
- **Primo avvio dopo l'aggiornamento:** la pagina di accesso compare sempre. I dati esistenti dell'utente 3 restano suoi: scegliere «Imposta password per utente3» e scegliere una password. Un database vuoto parte dalla registrazione.
- Database già in uso: i default non toccano né gruppi né categorie esistenti (restano anche eventuali duplicati); cambiano solo nomi e tassi delle valute non modificate.
- Chi usava `MYBUDGETS_USER_ID`/`config.json` per scegliere l'utente: ora serve il login (la variabile vale solo per sviluppo/test).
- Gli installer non sono firmati (avvisi SmartScreen/Gatekeeper). Il `.dmg` si costruisce solo su macOS/CI.
- Non incluso: recupero password, cifratura del database, aggiornamenti automatici, «Ripristina i dati di default». Installazione NSIS e `.dmg` da provare su Windows e Mac reali (vedi SPEC §7).

## [0.3.0] — 2026-11-09

Categorie per tipo, ordinamento, CSV nella pagina Spese e database in CSV.

### Aggiunto
- **Tipo dei gruppi di categorie** (F17): Entrata, Spesa, Risparmio, Investimento, Generico. I form mostrano solo le categorie adatte (le Generiche sempre); il server rifiuta quelle di tipo sbagliato in inserimento e al cambio di categoria. Migrazione n. 3 dello schema: i gruppi esistenti vengono classificati dal nome o dagli id 1–4 (1 Income, 2 Expense, 3 Saving, 4 Investment).
- **Ordinamento per colonna** (F16) cliccando sul titolo (crescente → decrescente → ordine originale) su tutte le tabelle principali, Recap e Patrimonio compresi.
- **Esporta/Importa database in CSV** (F18) in Impostazioni: scelta delle tabelle (tutte di default), una cartella con un CSV per tabella; l'importazione controlla prima i file, sostituisce le tabelle scelte in blocco unico e protegge dalle cancellazioni a cascata e dalle tabelle in uso.
- «Esporta CSV» sulle **Spese** (periodo selezionato, nomi leggibili) e colonna `isTaxDeductible` riconosciuta anche in importazione.
- 40 nuovi test unitari/integrazione e 12 nuovi scenari end-to-end (tra cui l'importazione dei CSV reali di gruppi e categorie).

### Modificato
- **Importa/Esporta spese in CSV** spostati da Impostazioni alla pagina **Spese** (F9). Il formato esportato è quello unico delle altre tabelle, non più quello dell'app PHP.
- Campo **Detraibile** allineato a sinistra con gli altri campi, etichetta a destra (F19).
- Dopo un'importazione (anche da MySQL) l'esito resta visibile: prima la pagina si ricaricava e il messaggio spariva subito.
- L'importazione da MySQL ora deduce il tipo dei gruppi di categorie (il vecchio database non lo ha).

### Rimosso
- Sezione «Spese in CSV» di Impostazioni (sostituita dai pulsanti nella pagina Spese) e il vecchio formato di esportazione delle spese.

### Motivazioni
- Il PHP distingueva le categorie solo con id scritti nel codice (gruppo 2 spese, gruppo 1 entrate): il tipo sul gruppo lo rende esplicito e modificabile.
- Il CSV per tabella è leggibile in Excel, permette backup e ripristino anche parziali e non richiede librerie aggiuntive.
- Controlli «tutto o niente» e protezioni sulle cascate: un file sbagliato non deve poter danneggiare i dati.

### Impatto
- **Migrazione automatica** del database esistente al primo avvio (aggiunta della colonna `type` ai gruppi): i gruppi di nome Income/Expense/Saving/Investment, o con id 1–4, vengono classificati; gli altri restano Generici e compaiono in tutti i form finché non li classifichi in Anagrafiche.
- I record esistenti con una categoria di tipo diverso restano validi e modificabili; il controllo scatta solo scegliendo una nuova categoria.
- Chi aveva script/abitudini sull'export spese nel formato PHP (colonne `Id,userID,…`) dovrà adattarsi al nuovo formato; l'importazione accetta ancora entrambi.
- L'esportazione di `user` contiene password cifrate: custodire i file.
- Non incluso: prova su server MySQL reale e su Windows (vedi SPEC §7); esportazione/importazione in un unico file ZIP.

## [0.2.0] — 2026-11-08

Leggibilità, tema e nuove esportazioni.

### Aggiunto
- **Tema chiaro/scuro/automatico** (F14): selettore in testata, scelta ricordata; adottato da pagine, tabelle, finestre di modifica e grafici.
- **Esportazione CSV** (F13) di Entrate, Risparmi, Investimenti, Conti e Trasferimenti: `id`, tutti i campi e colonne con i nomi leggibili di categoria, conto e pagatore; saldo attuale per i Conti; limitata al periodo selezionato.
- Righe alternate in tutte le tabelle (F15).
- Altezza massima di intestazione + 10 righe con barra di scorrimento e intestazione fissa per Entrate, Spese, Risparmi, Investimenti, Conti, Trasferimenti, Recap e Patrimonio (F15).
- 18 nuovi test unitari/integrazione (esportazione, tema) e 8 nuovi scenari end-to-end (tabelle, tema, esportazione con salvataggio reale del file).

### Modificato
- Titoli delle colonne allineati ai valori: numeri e importi a destra (prima i titoli erano sempre a sinistra) (F15).
- Il totale di Risparmi e Investimenti è ora sotto la tabella, sempre visibile.
- Testi lunghi mostrati su una riga con puntini; il testo completo è nel tooltip (necessario per avere righe di altezza costante, quindi «10 righe» esatte).

### Motivazioni
- Valori numerici con titolo a sinistra erano difficili da leggere; righe alternate e altezza fissa riducono la fatica visiva sulle tabelle lunghe.
- Il formato con `id` + nomi rende i file leggibili in Excel senza perdere i riferimenti per un futuro import.
- Tema «Automatico» come predefinito: rispetta la scelta del sistema senza imporre nulla.

### Impatto
- Nessuna modifica ai dati né allo schema del database: aggiornamento trasparente da 0.1.0.
- Il file CSV delle spese in Impostazioni è invariato (stesso formato dell'app PHP).
- Non incluso: pulsante di esportazione nella tabella Spese; limite di altezza per la tabella dei movimenti di un conto.

## [0.1.0] — 2026-11-07

Primo rilascio: parità funzionale con l'app PHP (ETF escluso) più modifica e cancellazione.

### Aggiunto
- App Electron + TypeScript con interfaccia React/Vite e grafici Chart.js (F1–F8).
- Database SQLite con schema identico al dump MySQL e sistema di migrazioni idempotenti.
- Accesso al DB tramite repository e adattatori scritti a mano (`SqliteDatabase`, `MysqlDatabase` opzionale).
- Dashboard, Conti (saldo e movimenti), Spese, Entrate, Risparmi, Investimenti, Recap, Patrimonio.
- **Modifica e cancellazione** per tutte le entità, con messaggio chiaro quando un elemento è in uso (F10).
- Pagina Anagrafiche per gruppi di categorie, categorie e pagatori.
- Utente corrente configurabile tramite `UserContext` (default 3) (F11).
- Import/export CSV delle spese, a colonne per nome e «tutto o niente» (F9).
- Importazione dei dati dal database MySQL esistente (F12).
- 112 test automatici (Vitest) e 7 scenari end-to-end (Playwright).

### Motivazioni
- Schema e nomi identici al dump: importazione banale e ritorno a MySQL possibile.
- Repository + adattatori scritti a mano: portabilità SQLite⇄MySQL con meno dipendenze possibile.
- `UserContext`: il futuro login non richiede di toccare repository né UI.

### Impatto
- Nuova applicazione: nessuna migrazione richiesta. I dati esistenti si portano con «Impostazioni → Importa da MySQL».
- Differenze rispetto all'app PHP (correzioni): query parametrizzate; import CSV per nome colonna e senza usare `Id` come `userID`; nessun valore fittizio precompilato in Patrimonio; recap senza riga con anno nullo.
- Non incluso: sezione ETF, login, installer, prova su server MySQL reale (vedi SPEC §7).
