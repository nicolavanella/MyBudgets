# SPEC — myBudgets (versione Electron)

**Versione specifiche:** 0.12 — allineata al rilascio 0.9.0 dell'app
**Data:** 2026-12-11

## 1. Obiettivo
Replicare in un'app desktop Electron le funzionalità dell'app PHP (myBudgets-PHP),
aggiungendo modifica e cancellazione, per poi migliorarla e svilupparne di nuove.

- **Fase 1 (rilascio 0.1.0, completata):** parità funzionale (escluso ETF) + CRUD completo.
- **Rilascio 0.2.0:** leggibilità delle tabelle, tema chiaro/scuro, esportazione CSV delle entità.
- **Rilascio 0.9.0:** conto predefinito anche per Risparmi e Investimenti (e flag/IBAN/BIC non più nella tabella Conti), menu «Colonne» in Entrate, Spese, Risparmi, Investimenti, ETF e Crypto, grafici ETF spostati sotto le operazioni, grafici Crypto, Crypto nel Recap e nel Patrimonio.
- **Rilascio 0.8.0:** completamento automatico di Nome e Descrizione con categoria suggerita (Spese/Entrate), conto predefinito separato per entrate e spese, grafici nella pagina ETF (barre e torta per tag), nuova sezione Crypto (operazioni, posizioni, prezzi da Yahoo Finance).
- **Rilascio 0.7.1:** compilazione dell'interfaccia in più file (nessun avviso di Vite sui 500 kB).
- **Rilascio 0.7.0:** sezione ETF (passo 1: replica dei meccanismi dell'app PHP), con le operazioni ETF per utente.
- **Rilascio 0.6.0:** colori dei grafici dai gruppi di categorie, ricerca in Spese/Entrate/Risparmi/Investimenti, mesi della media nei riepiloghi, ordine per id delle categorie, nuovo Recap (Investimenti = investito, colonna Profitti), filtro anni a 10 anni.
- **Rilascio 0.5.0:** profilo utente e cambio password, backup automatico alla chiusura, funzioni sull'intero database riservate agli amministratori, API non deprecate di Electron per «Resta connesso».
- **Rilascio 0.4.0:** accesso e registrazione utenti, dati di default al primo avvio, build e installer per Windows (NSIS), macOS e Linux.
- **Rilascio 0.3.0:** categorie per tipo nei form, ordinamento per colonna, CSV delle spese nella pagina Spese, esportazione/importazione del database in CSV.
- **Fase 2 (futura):** sezione ETF, login, nuove funzioni.

## 2. Funzionalità

### 2.1 In ambito (Fase 1)
| # | Area | Origine PHP | Descrizione | Stato |
|---|------|-------------|-------------|-------|
| F1 | Dashboard | `index.php` | Totali entrate/spese/risparmi/investimenti con filtro mese / anno / tutto; confronto totali e andamento mensile (grafici) | ✅ |
| F2 | Conti | `accounts.php`, `addAccountTransfer.php` | Elenco conti con saldo attuale, movimenti per conto, trasferimenti tra conti | ✅ |
| F3 | Spese | `expenses.php`, `addExpense.php` | Elenco con filtro, riepilogo per categoria e priorità, grafico | ✅ |
| F4 | Entrate | `incomes.php`, `addIncome.php` | Elenco con filtro, riepilogo per priorità, grafico per anno/categoria | ✅ |
| F5 | Risparmi | `savings.php` | Elenco con filtro e totale | ✅ |
| F6 | Investimenti | `investments.php` | Elenco con filtro e totale | ✅ |
| F7 | Recap | `recap.php` | Riepilogo annuale con percentuali e grafico. Dalla 0.6.0: **Investimenti** = somma di `investedAmount` (per anno di inizio, come la dashboard); colonna **Profitti** = `currentValue − investedAmount` (0 se il valore attuale manca); **Patrimonio** = Risparmi + Investimenti + Profitti; «Inv. %» calcolata sull'investito. **Dalla 0.9.0** (F36) anche la colonna **Crypto** e «Crypto %», con Patrimonio = Risparmi + Investimenti + Crypto + Profitti | ✅ |
| F8 | Patrimonio | `wealth.php` | Salvataggio annuale con min/max storici, elenco | ✅ |
| F9 | Import/Export CSV delle spese | `import_process.php`, `export_process.php` | Pulsanti «Importa CSV» ed «Esporta CSV» nella pagina **Spese** (dalla 0.3.0; prima in Impostazioni). L'export usa il formato unico di F13; l'import riconosce le colonne per nome, rispetta `isTaxDeductible`, è «tutto o niente» e mostra gli errori riga per riga | ✅ |
| F10 | Modifica e cancellazione | — (nuovo) | Update/Delete per conti, trasferimenti, spese, entrate, risparmi, investimenti, patrimonio, categorie, gruppi, pagatori | ✅ |
| F11 | Utente corrente | — (nuovo) | `UserContext` unica sorgente di `userID`. Dalla 0.4.0 l'implementazione è la sessione di login (`SessionUserContext`); `MYBUDGETS_USER_ID` resta solo come accesso automatico di sviluppo/test (spento di default); `config.json` non è più letto | ✅ |
| F12 | Importazione da MySQL | — (nuovo) | Copia in SQLite di tutti i dati del DB MySQL, preservando gli id | ✅ (vedi §7) |
| F13 | Esportazione CSV delle entità | — (nuovo, 0.2.0; Spese dalla 0.3.0) | Pulsante «Esporta CSV» su Spese, Entrate, Risparmi, Investimenti, Conti e Trasferimenti. File con `id` + tutti i campi + colonne con i **nomi** leggibili (categoria, conto, pagatore); per i Conti anche `currentAmount`. Rispetta il periodo selezionato nella pagina (per Conti e Trasferimenti, privi di filtro, esporta tutto). Nome file `entrate-AAAA-MM-GG.csv`, UTF-8 con BOM | ✅ |
| F14 | Tema chiaro/scuro | — (nuovo, 0.2.0) | Selettore Automatico (segue il sistema) / Chiaro / Scuro in testata; scelta ricordata; vale per pagine, tabelle, finestre e grafici (ridisegnati) | ✅ |
| F15 | Leggibilità delle tabelle | — (nuovo, 0.2.0) | Titoli allineati ai valori (numeri e importi a destra), righe alternate, altezza massima di intestazione + 10 righe con scorrimento e intestazione fissa; testi lunghi su una riga con puntini e testo completo nel tooltip | ✅ |

| F16 | Ordinamento per colonna | — (nuovo, 0.3.0) | Clic sul titolo: crescente → decrescente → ordine originale (▲/▼ sulla colonna attiva, anche da tastiera). Su tutte le tabelle di Entrate, Spese, Risparmi, Investimenti, Conti, Trasferimenti, Recap, Patrimonio e Anagrafiche. Ordina per ciò che si vede (nomi per conti/categorie, date cronologiche, numeri come numeri, testi all'italiana con numeri «naturali»); i valori mancanti restano in fondo | ✅ |
| F17 | Categorie per tipo | — (nuovo, 0.3.0) | Ogni gruppo di categorie ha un **tipo** (Entrata, Spesa, Risparmio, Investimento, Generico). Nei form Spese/Entrate/Risparmi/Investimenti compaiono solo le categorie del tipo giusto più quelle Generiche; la categoria già assegnata a un record in modifica resta selezionabile («altro tipo»). Il server rifiuta categorie di tipo sbagliato in inserimento e quando la categoria cambia (vale anche per l'import CSV delle spese). Tipo dedotto per i dati esistenti: dal nome del gruppo (income/expense/saving/investment e equivalenti italiani), altrimenti dagli id 1–4 (1 Income, 2 Expense, 3 Saving, 4 Investment), altrimenti Generico | ✅ |
| F18 | Database in CSV | — (nuovo, 0.3.0) | In Impostazioni: **Esporta** (scelta delle tabelle, tutte di default → un `<tabella>.csv` per tabella in una cartella, colonne grezze con gli id, UTF-8 con BOM) e **Importa** (scelta cartella → elenco dei file riconosciuti con controllo di intestazioni e valori → sostituzione del contenuto delle tabelle selezionate, tutto o niente). Campo vuoto = NULL. Si può importare un CSV senza la colonna `type` dei gruppi (viene dedotta) | ✅ |
| F19 | Campo «Detraibile» allineato | — (0.3.0) | La casella è allineata a sinistra con gli altri campi, con l'etichetta a destra e centrata sulla riga | ✅ |

| F20 | Accesso e registrazione | — (nuovo, 0.4.0) | Pagina di accesso (nome utente o email + password, «Resta connesso» facoltativo) e di registrazione (nome utente, nome completo, email, password con conferma), con validazione immediata e messaggi in italiano. Logout dall'intestazione. Password con `scrypt` (Node, nessuna dipendenza); «Resta connesso» usa le API asincrone non deprecate di Electron (`safeStorage.isAsyncEncryptionAvailable`, `encryptStringAsync`, `decryptStringAsync`, con ricifratura se richiesta dal sistema); errore di accesso generico; rallentamento dopo 5 errori di fila (30 s, raddoppia, max 15 min). **Ogni** chiamata ai dati è rifiutata dal processo principale (`UNAUTHENTICATED`) senza utente connesso, comprese le finestre di file. Primo account su database senza password utilizzabili = amministratore, i successivi utenti normali. **Account esistenti** (utente 3 di versioni precedenti o importati da MySQL) con password vuota o in formato non riconosciuto compaiono in «Account esistenti senza password»: si imposta una password e i dati restano loro. «Resta connesso»: token casuale cifrato con la protezione del sistema operativo (Electron `safeStorage`), valido 30 giorni dall'ultimo uso, un solo token per computer; disattivato se il sistema non offre cifratura. Dopo un'importazione che elimina l'utente connesso si torna all'accesso | ✅ |
| F21 | Dati di default al primo avvio | — (nuovo, 0.4.0) | Valute (4, con tassi), gruppi (4) e categorie (29) dai CSV in `resources/defaults`, con gli id del file e il tipo dei gruppi dedotto. Caricati **una sola volta** (marcatore in `app_settings`): gruppi e categorie solo se entrambe le tabelle sono vuote; valute mancanti aggiunte e valute non modificate (senza tasso, cioè il seme della migrazione 2) aggiornate con i dati del file; nulla di ciò che l'utente ha cambiato viene toccato; cancellando dati i default non tornano. Tabelle condivise: valgono per tutti gli utenti | ✅ |
| F22 | Build e installer | — (nuovo, 0.4.0) | `electron-builder` (solo sviluppo): **Windows** installer NSIS guidato (x64, per utente senza permessi di amministratore, scelta cartella, collegamenti, disinstallatore, dati utente conservati), **macOS** `.dmg` (x64 e arm64), **Linux** `AppImage` e `.deb` (x64). Comandi `npm run dist:win|dist:mac|dist:linux|dist|pack`; flusso GitHub Actions su tre sistemi che pubblica gli installer come artefatti e, su tag `v*`, in una Release. Icona provvisoria in `build/icon.png`. Pacchetti non firmati (vedi §7) | ✅ |

| F23 | Backup automatico | — (nuovo, 0.5.0) | In Impostazioni (solo amministratori): scelta della **cartella di backup** (selettore di cartelle), casella «Backup automatico alla chiusura dell'app» (attivabile solo con la cartella impostata), pulsante «Esegui backup adesso», stato dell'ultimo backup (data, origine «alla chiusura»/«manuale», esito o errore) ed elenco dei backup. Alla chiusura normale dell'app, se attivo, si salva una copia **completa e coerente** del database (tutti gli utenti, API di backup di SQLite) come `mybudgets-backup-AAAA-MM-GG_HHMMSS.sqlite`; la copia viene scritta come file temporaneo, resa autonoma (non WAL, quindi un solo file), verificata con `integrity_check` e solo poi rinominata. **Massimo 10 backup**: oltre, il più vecchio viene eliminato; la rotazione tocca **solo** file con questo nome, mai altri della cartella. Tempo massimo di 30 secondi alla chiusura; un errore (cartella sparita, disco pieno…) non blocca la chiusura, resta registrato e si vede alla riapertura. Impostazioni per installazione (non per utente) in `app_settings` | ✅ |
| F24 | Profilo utente e cambio password | — (nuovo, 0.5.0) | Cliccando il nome utente nell'intestazione si apre il **profilo**: modifica di nome utente, nome completo ed email (stesse regole e controlli di unicità della registrazione, senza distinguere maiuscole; il ruolo si vede ma non si cambia) e **cambio password** (richiede la password attuale; gli errori contano come tentativi falliti e vengono rallentati; la nuova password segue le regole della registrazione e deve essere diversa dall'attuale). Dopo il cambio le sessioni «Resta connesso» dell'utente vengono invalidate; la sessione corrente continua. L'intestazione si aggiorna subito | ✅ |
| F25 | Funzioni sull'intero database riservate agli amministratori | — (nuovo, 0.5.0) | Esporta/importa database (CSV), importazione da MySQL e backup (impostazioni, esecuzione e finestre di scelta cartella) sono permessi solo agli **amministratori**; il controllo è nel processo principale (risposta `FORBIDDEN`) e l'interfaccia nasconde le sezioni agli altri utenti. Amministratore = ruolo «admin» (il primo account registrato, o gli account esistenti con quel ruolo, come l'utente 3). **Se nel database non esiste alcun amministratore, le funzioni restano aperte a tutti** (nessun blocco possibile). Le esportazioni dei propri dati (Spese, Entrate…) restano per tutti | ✅ |

| F26 | Ricerca, mesi della media, ordine per id | — (nuovo, 0.6.0) | **Ricerca** in Spese, Entrate, Risparmi e Investimenti, subito dopo i filtri Mese/Anno: testo libero, tutte le parole devono comparire (anche in campi diversi), senza distinguere maiuscole e accenti, nei campi Nome, Descrizione, Categoria, Data, Conto e Tag (i tag esistono solo in Spese ed Entrate). La data si cerca come appare (`05/11/2026`, `5/11/2026`, `11/2026`) o in formato ISO (`2026-11`). Si combina con il periodo e restringe **tabella, totale, riepiloghi, grafici ed esportazione CSV**; il grafico delle Entrate per anno resta su tutti gli anni ma segue la ricerca. Con una ricerca i **mesi della media** restano quelli del periodo (non delle sole righe trovate). **Mesi della media** mostrati nella riga «Totale» di «Per categoria» e «Per priorità» (come nel PHP: «1 mese», «11 mesi»). **Ordine per id** (ordine originale della tabella `category`) in «Per categoria», in Anagrafiche (categorie e gruppi) e nei menu categoria dei form. **Filtro Anno**: da 10 anni fa a un anno nel futuro | ✅ |
| F27 | Colori dei grafici dai gruppi | — (nuovo, 0.6.0) | I grafici usano `categorygroup.color`: **Home** e **Recap** colorano le serie Entrate/Spese/Risparmi/Investimenti con il colore del primo gruppo (per id) di quel tipo (ripiego sui colori predefiniti se manca o non è valido). **Spese per categoria**: ogni barra ha il colore del gruppo della categoria; le categorie «extra» (priorità ≠ 0) usano un rosso più scuro derivato dallo stesso colore (più scuro al crescere della priorità), con legenda Principali/Extra. **Entrate per anno e categoria**: le categorie dello stesso gruppo hanno sfumature diverse del colore del gruppo (in ordine di id). Il colore di un gruppo si modifica in Anagrafiche e deve essere nel formato `#RRGGBB` (validato) | ✅ |

| F29 | Sezione ETF | `etf.php`, `etf2.php`, `etf3.php`, `addEtf.php`, `updateEtfPrices.php` | Pagina **ETF** raggiungibile dal sottomenu «Investimenti ▾ → ETF» (clic o tastiera). **Filtro Data** (Mese/Anno/Tutto, **predefinito Tutto**) e **ricerca** (strumento, ISIN, broker, tag, tipo di operazione, data) restringono recap, posizioni, operazioni ed esportazione. **Recap**: Num ETF (ISIN distinti con quantità > 0), Quantità, Capitale investito, Valore attuale. **Posizioni** (tabella aggregata, ordinabile): raggruppate per ISIN + broker + tag (come etf.php), solo posizioni aperte (quantità > 0), colonne ISIN / Strumento, Q.tà, Broker, Tags, Investito, Valore, Prezzo e Data quotazione, P/L (con %). **Operazioni** con uno switch: elenco delle operazioni (etf2.php) oppure vista *Raggruppate* con le operazioni espandibili (etf.php). **Pulsanti**: «Nuova operazione» (form con ISIN in maiuscolo, suggerimenti da strumenti/broker noti, anteprima di subtotale e totale; modifica ed eliminazione anche dalle viste), «Aggiorna prezzi», «Esporta CSV» (della vista attiva: operazioni oppure gruppi). **Regole di calcolo**: quantità = acquistate − vendute; investito = totale degli acquisti − totale delle vendite; prezzo medio = investito / quantità; valore = quantità × prezzo; P/L = valore − investito, P/L % su investito. Il **totale** si calcola nel processo principale: acquisto = prezzo × quantità + commissione; **vendita = prezzo × quantità − commissione** (netto incassato; nel PHP la commissione si sommava anche alle vendite, le vendite già salvate non cambiano). **Prezzi**: ultima quotazione di `etf_price`; se manca si usa il prezzo medio e la posizione è «stimata»; oltre 7 giorni è «vecchia». **Aggiorna prezzi**: anteprima da Yahoo Finance (endpoint non ufficiale) per ogni ETF posseduto, con ticker, prezzo e data modificabili, esito per riga, «Riprova con questi ticker» e salvataggio selettivo; il ticker confermato si salva in `etf_price.symbol` (suggerimento iniziale dai 9 ticker di `updateEtfPrices.php`); un prezzo si può anche inserire a mano. I prezzi sono **comuni a tutti gli utenti**; ogni utente salva solo ISIN che possiede | ✅ |
| F30 | Compilazione dell'interfaccia | — (0.7.1) | `vite build` non segnala più «Some chunks are larger than 500 kB»: React e Chart.js sono compilati in file separati (`vendor-react`, `vendor-chart`, configurati in `vite.config.mts` con `codeSplitting`), il codice dell'app resta in un file piccolo (~93 kB; i tre file stanno tutti sotto i 220 kB). Nessuna modifica al comportamento: l'interfaccia si carica da disco con percorsi relativi, anche impacchettata. Un test controlla che l'avviso non ricompaia | ✅ |
| F31 | Completamento automatico in Spese/Entrate | — (nuovo, 0.8.0) | Nei form di **Nuova/Modifica spesa e entrata**, Nome e Descrizione propongono mentre si scrive le voci già usate dall'utente (menu sotto il campo: frecce, Invio/Tab per scegliere, Esc per chiudere; senza maiuscole/accenti; prima chi inizia col testo, poi chi lo contiene; max 8 voci; nulla a campo vuoto). Il menu del Nome mostra la descrizione, quello della Descrizione il nome (le descrizioni dello stesso nome già scritto vengono prima). **Solo nei nuovi inserimenti**, scrivendo o scegliendo un nome già usato si propongono la **categoria più usata** con quel nome (a parità la più recente) e la **descrizione dell'ultima voce** che ne ha una, ma solo se la categoria esiste ed è adatta al tipo (Spesa/Entrata) e solo nei campi che l'utente non ha già scelto a mano; compare un avviso «proposte dalle voci precedenti». I suggerimenti arrivano dal processo principale (`getEntrySuggestions`, solo voci dell'utente e del tipo richiesto) | ✅ |
| F32 | Conto predefinito per entrate e spese | — (nuovo, 0.8.0) | Nel form del **Conto** quattro caselle: «Predefinito per le nuove entrate», «…nuove spese», «…nuovi risparmi» e «…nuovi investimenti» (colonne `account.isDefaultIncome` / `isDefaultExpense` / `isDefaultSaving` / `isDefaultInvestment`, incluse nell'esportazione CSV; **dalla 0.9.0 non compaiono nella tabella Conti, che non mostra più nemmeno IBAN e BIC/SWIFT**: restano nel form). Per ogni utente **al massimo un conto per tipo** (le quattro scelte sono indipendenti) (il codice toglie il flag agli altri in una transazione; indici parziali univoci lo garantiscono anche nel database); lo stesso conto può essere predefinito per entrambi, oppure due conti diversi. Nei **nuovi** inserimenti il campo Conto di Nuova entrata / spesa / risparmio / investimento parte dal conto predefinito del rispettivo tipo e si può cambiare; in modifica non cambia nulla. Eliminando il conto il predefinito sparisce da solo | ✅ |
| F33 | Grafici nella pagina ETF | — (nuovo, 0.8.0) | **In fondo alla pagina, sotto la tabella «Operazioni ETF»** (dalla 0.9.0; prima stavano sopra le tabelle): **barre** con, per ogni posizione aperta, il capitale **investito** e il **valore attuale** (strumenti uguali in più posizioni si distinguono con broker e tag); **torta** con la distribuzione del **valore attuale per tag**. I tag si separano con virgola o punto e virgola; il valore di una posizione con **più tag è diviso in parti uguali** tra i tag (la torta somma sempre al valore totale delle posizioni); senza tag = «Senza tag»; tag uguali a meno di maiuscole si sommano. I grafici seguono filtro Data e ricerca; senza posizioni mostrano «Nessuna posizione aperta». Calcolati dalle posizioni già caricate (`src/shared/etfCharts.ts`) | ✅ |
| F34 | Sezione Crypto | — (nuovo, 0.8.0) | Pagina **Crypto** dal sottomenu «Investimenti ▾ → Crypto» (dopo ETF), con la stessa struttura degli ETF: filtro Data (predefinito Tutto) e ricerca (nome, simbolo, piattaforma, tag, tipo, data); **Recap** (Num crypto, Capitale investito, Valore attuale, P/L); tabella **Posizioni** (gruppi simbolo + piattaforma + tag con quantità > 0; Crypto, Q.tà, Piattaforma, Tags, Investito, Valore, Prezzo e Data quotazione, P/L con %); **Operazioni** (elenco o *Raggruppate* con operazioni espandibili); «Nuova operazione» (simbolo in maiuscolo con suggerimento di nome e piattaforma delle crypto note, anteprima di subtotale e totale; modifica/eliminazione dalle viste), «Aggiorna prezzi», «Esporta CSV». **Dati**: tabelle `crypto` (operazioni, per utente, colonne in inglese: `date, operation BUY/SELL, platform, name, symbol, price, quantity, subtotal, fee, total, tags`) e `crypto_price` (prezzi **comuni a tutti**, una riga per simbolo: `price, price_date, currency, ticker, exchange, updated_at`). **Regole**: come gli ETF (quantità = acquisti − vendite; investito = totale acquisti − totale vendite; prezzo medio = investito/quantità; valore = quantità × prezzo; P/L = valore − investito; prezzo «stimato» dal prezzo medio se manca la quotazione, «vecchia» oltre 7 giorni; totale acquisto = importo + commissione, vendita = importo − commissione), con **quantità e prezzi fino a 8 decimali** e importi in euro a 2. La piattaforma (exchange o wallet) è facoltativa. **Aggiorna prezzi** (funzione `fetchCryptoPrices` + `saveCryptoPrices`): anteprima da Yahoo Finance per ogni crypto posseduta, ticker proposto `SIMBOLO-EUR` (o quello salvato), prezzo e data modificabili, «Riprova con questi ticker», salvataggio selettivo e prezzo manuale; **si accettano solo quotazioni in euro** (un ticker in altra valuta è rifiutato). La finestra è la stessa degli ETF (`PricesDialog`). **Grafici** (0.9.0) sotto «Operazioni Crypto»: barre con investito e valore attuale per posizione e torta del valore attuale **per crypto** (somma delle posizioni della stessa moneta; predefinita) oppure **per tag** (regola degli ETF), con scelta «Per crypto / Per tag». Dalla 0.9.0 le crypto **entrano nel Recap e nel Patrimonio** (F36); **non** nei totali della Dashboard (che usano la tabella `investment`) | ✅ |
| F35 | Menu «Colonne» nelle tabelle | — (nuovo, 0.9.0) | In Entrate, Spese, Risparmi, Investimenti, ETF e Crypto, **dopo la barra di ricerca**, un menu a tendina con una casella per colonna (spuntata = visibile; Esc, clic fuori o ripremere il pulsante lo chiudono; «Ripristina predefinite»). Il pulsante indica quante colonne sono nascoste. **Sempre visibili** le colonne che identificano la riga (Data e Nome; Crypto/ISIN-Strumento) e i pulsanti di azione. In ETF e Crypto il menu ha tre gruppi — Posizioni, Operazioni, Raggruppate — perché ogni vista ha le proprie colonne. **Predefiniti**: tutte visibili, tranne nelle **Entrate** dove **Note e Tag** sono nascoste. La scelta è **salvata per utente** (`app_settings`, chiave `columns:<utente>:<sezione>`, solo le colonne *nascoste*, così le colonne future compaiono da sole); se non si è mai scelto valgono i predefiniti. L'esportazione CSV resta sempre completa | ✅ |
| F36 | Crypto nel Recap e nel Patrimonio | — (nuovo, 0.9.0) | **Recap**: nuove colonne **Crypto** (investito netto dell'anno = acquisti − vendite delle operazioni di quell'anno, anche negativo) e **Crypto %** (sulle entrate); **Profitti** comprende anche il P/L (valore attuale − investito) delle posizioni crypto **aperte**, assegnato all'anno della prima operazione del gruppo (come per gli investimenti, che usano la data di inizio); le posizioni chiuse contano solo tramite l'investito netto; **Patrimonio** = Risparmi + Investimenti + Crypto + Profitti. Compaiono anche gli anni con sole crypto. L'ordine delle colonne resta Investimenti → Profitti → Crypto. Il grafico del Recap non cambia. **Patrimonio** (pagina): il campo «Crypto» si **precompila** con il valore attuale della sezione Crypto (una volta, se è vuoto) con un avviso e il pulsante «Usa questo valore»; resta modificabile | ✅ |

### 2.2 Fuori ambito (rimandato)
- **ETF, passo 2** (da analizzare insieme): gestione corretta del costo medio con profitti realizzati separati, conversione di valuta (oggi tutti gli importi si considerano in euro e `cambio` è solo un'informazione), storico dei prezzi (`prezzi_storici.json`), riordino e ridenominazione delle tabelle (colonne in italiano), pagina «live» di etf3.php.
- Recupero password, avatar, gestione dei ruoli (promuovere/declassare utenti), ripristino da backup dall'interfaccia, cifratura dei backup, aggiornamenti automatici, pulsante «Ripristina i dati di default».
- Tabelle `transaction` / `transactionentry` (partita doppia, quasi inutilizzate nell'app PHP): create e importate, senza interfaccia.

## 3. Modello dati
Schema SQLite v1 = replica del dump MySQL `Dump20261001` (stessi nomi di tabelle e colonne):
`user`, `account`, `accounttransfer`, `category`, `categorygroup`, `currency`, `expense`, `income`,
`investment`, `saving`, `payers`, `wealth`, `transaction`, `transactionentry`, `etf`, `etf_price`, `crypto`, `crypto_price`
(le ultime due dalla 0.8.0; nomi di colonna in inglese)
(dalla 0.7.0 `etf` ha `userID`, come le altre tabelle; `etf_price` ha `price` e `price_date` facoltativi per poter salvare il ticker prima della prima quotazione; `etf_prices`, duplicata di `etf_price`, è stata **eliminata**)
+ `schema_migrations` (stato delle migrazioni), `app_settings` (marcatori interni, es. default già caricati) e `auth_session` (sessioni «Resta connesso»: solo l'hash SHA-256 del token). Le ultime tre non fanno parte di esportazione/importazione del database.

Conversioni di tipo: DECIMAL→REAL (importi arrotondati a 2 decimali in scrittura e in lettura),
date/datetime→TEXT ('AAAA-MM-GG[ HH:MM:SS]'), tinyint(1)→INTEGER, ENUM→TEXT con CHECK.
Le chiavi esterne sono attive e identiche al dump. `modifiedAt` è aggiornato dal codice (SQLite non ha ON UPDATE).
Le impostazioni del backup (`backup.folder`, `backup.enabled`, `backup.last`) stanno in `app_settings`.
Migrazione 5 (0.7.0): `etf` ricostruita con `userID NOT NULL` (chiave esterna con cancellazione a cascata) — le operazioni esistenti vanno all'utente 3 se esiste, altrimenti al primo amministratore, altrimenti al primo utente; se esistono operazioni ma nessun utente si crea l'account segnaposto «utente3» (reclamabile); `etf_price` ricostruita con prezzo e data facoltativi; `etf_prices` eliminata.
Migrazione 6 (0.8.0): colonne `account.isDefaultIncome` e `isDefaultExpense` (INTEGER NOT NULL DEFAULT 0, con indici parziali univoci per `userID`) e tabelle `crypto` (con `userID` a cascata) e `crypto_price`. I conti esistenti restano senza predefinito. L'importazione di CSV o di MySQL precedenti alla 0.8.0 (senza queste colonne/tabelle) funziona: i flag mancanti valgono 0.
Migrazione 7 (0.9.0): colonne `account.isDefaultSaving` e `isDefaultInvestment` (con indici parziali univoci), stesse regole della 6.
Migrazione 2: valute di base (EUR, USD, GBP, CHF).
Migrazione 3 (0.3.0): colonna `categorygroup.type` (INCOME, EXPENSE, SAVING, INVESTMENT, ANY; default ANY) con classificazione dei gruppi esistenti. Il vecchio DB MySQL non ha questa colonna: l'importazione la deduce con la stessa regola.

## 4. Anomalie dell'app PHP e decisioni
| # | Anomalia | Decisione |
|---|----------|-----------|
| 1 | `userID = 3` fisso | Sostituito da accesso e sessione (F11, F20) |
| 2 | Query per interpolazione di stringhe | Corretto: solo query parametrizzate |
| 3 | Credenziali DB in chiaro | Corretto: MySQL solo per l'import, credenziali inserite a runtime e mai salvate |
| 4 | Nessuna modifica/cancellazione | Gestito da F10 |
| 5 | `etf_price` / `etf_prices` duplicate (due pagine leggevano tabelle diverse) | **Risolta in 0.7.0**: si usa solo `etf_price`; `etf_prices` è stata eliminata |
| 8 | Tre versioni della pagina ETF (`etf`, `etf2`, `etf3`) con regole diverse | **Consolidate in 0.7.0** in un'unica pagina: posizioni (etf2/etf3), operazioni (etf2) e vista raggruppata (etf), con le vendite trattate come in etf.php |
| 9 | Colonne ETF in italiano | Mantenute (passo 2). Le nuove tabelle `crypto` e `crypto_price` (0.8.0) usano invece nomi inglesi |
| 10 | Yahoo Finance non ufficiale; mappa ISIN→ticker scritta nel codice e discordante tra `etf3.php` e `updateEtfPrices.php` | **0.7.0**: Yahoo resta (anteprima modificabile, errori per riga, prezzo manuale); il ticker si salva in `etf_price.symbol` (suggerimenti dai 9 di `updateEtfPrices.php`) |
| 15 | `etf2.php` ignorava le vendite; `etf.php` le sottraeva; `addEtf.php` sommava la commissione anche alle vendite | **0.7.0**: vendite sottratte (etf.php); totale di vendita = importo − commissione. Il costo medio corretto è rimandato al passo 2 |
| 16 | Le operazioni ETF non avevano proprietario | **0.7.0**: `etf.userID`, come le altre tabelle |
| 6 | `transaction`/`transactionentry` inutilizzate | Schema mantenuto, nessuna UI |
| 7 | FK mancanti (`payers.userID`, `income/saving/investment.categoryID`, `income.payerID`) | **Decisione presa:** schema identico al dump (nessuna FK aggiunta); i controlli di esistenza sono fatti dal codice in scrittura. Da rivalutare in Fase 2 |
| 11 | Import CSV: `Id` usato come `userID`, colonne per posizione | Corretto: colonne per nome, `Id`/`userID` ignorati, tutto-o-niente |
| 12 | Incoerenza: la dashboard somma `investedAmount`, il recap `currentValue` | **Risolta in 0.6.0**: il Recap usa `investedAmount` (come la dashboard) e mostra i profitti (`currentValue`) in una colonna a parte |
| 13 | `wealth.php` precompilava valori fittizi (cash, crypto…) | Rimossi: i campi partono vuoti |
| 14 | Recap: riga con anno nullo per investimenti senza data | Corretto: esclusa |
| 17 | Filtro Anno del codice partiva da 15 anni fa, mentre F26 e il test prevedevano 10 | **0.8.0**: corretto a 10 anni fa (come da F26) |

## 5. Stack tecnologico (confermato)
- **Electron** 45 + **TypeScript** 7 (Node 22+ per gli strumenti)
- Interfaccia: **React** 19 + **Vite** 8, **Chart.js** 4 (grafici)
- Database: **SQLite** via `better-sqlite3` 13 (binari N-API precompilati: nessuna ricompilazione per Electron)
- Accesso al DB: **repository con adattatori scritti a mano** (interfaccia `Database` + `Dialect`), senza ORM né query builder
- MySQL: `mysql2` come dipendenza **opzionale**, usata solo da `MysqlDatabase`
- Installer: **electron-builder** 26 (dipendenza di sviluppo; NSIS per Windows, dmg per macOS, AppImage/deb per Linux)
- Password: `scrypt` di Node (`node:crypto`); sessione ricordata con `safeStorage` di Electron
- Test: **Vitest** (unitari e integrazione), **Playwright** (end-to-end sull'app Electron reale)
- CSV scritto a mano (nessuna dipendenza)

## 6. Architettura
```
Renderer (React)  --IPC 'api'-->  main/api.ts  -->  repository  -->  Database (interfaccia)
   solo UI                         (UserContext)      (SQL portabile)    ├─ SqliteDatabase
                                                                          └─ MysqlDatabase (opz.)
```
- La UI non accede a Node né al DB (contextIsolation, sandbox, CSP).
- Metadati delle entità condivisi (`src/shared/entities.ts`): guidano validazione e form.
- SQL portabile: filtri per periodo con intervalli di date; anno/mese tramite `Dialect`.
- Una sola connessione SQLite con coda seriale: nessun intreccio tra transazioni.

## 7. Limiti noti (aggiornati alla 0.4.0)
- `MysqlDatabase` (e quindi F12 contro un server reale) **non è stato provato** su un server MySQL: la logica di copia è testata con una sorgente simulata, ma la connessione reale va verificata dall'utente.
- E2E eseguiti su Linux (Xvfb); su Windows non ancora provati.
- **Installer non firmati**: Windows mostra l'avviso SmartScreen; macOS richiede un'approvazione manuale (la firma e la notarizzazione richiedono un account Apple Developer). I punti di aggancio per i certificati ci sono (`SIGN=1`, `CSC_LINK`…).
- Il `.dmg` si costruisce **solo su macOS** (o sul runner macOS della CI) e non è stato né costruito né provato qui.
- L'installer NSIS è stato **generato** (da Linux, con Wine) e il contenuto dell'app Windows controllato, ma **l'installazione non è stata eseguita con successo in questo ambiente** (sotto Wine l'installazione silenziosa non si completa): va provata su un Windows reale. AppImage e `.deb` sono stati generati; l'app Linux impacchettata è stata avviata e provata.
- Il login protegge l'USO dell'app ma **il file SQLite non è cifrato**: chi lo apre con altri strumenti vede i dati. Lo stesso vale per i **backup**, che contengono tutti i dati e le password cifrate: vanno conservati in un posto sicuro.
- Il backup parte alla chiusura **normale** dell'app (X della finestra, Alt+F4, Ctrl+Q/Cmd+Q). Non parte se l'app viene terminata di forza, va in crash o il computer si spegne bruscamente. Aprendo e chiudendo l'app molte volte senza cambiare nulla, i backup più vecchi vengono comunque sostituiti (si tengono sempre gli ultimi 10).
- Il **ripristino** da un backup non ha ancora un comando nell'app: un backup è un normale file del database SQLite (da sostituire a `mybudgets.sqlite` con l'app chiusa).
- Non esiste il recupero della password (app offline, nessuna email): chi la dimentica non può rientrare dall'interfaccia.
- Chiunque abbia accesso al computer può impostare la password di un account «senza password» (database di versioni precedenti o importati): è il compromesso scelto per non perdere i dati esistenti.
- Gruppi, categorie e valute sono **condivisi tra tutti gli utenti**: una modifica fatta da uno la vedono tutti.
- «Resta connesso» richiede la cifratura del sistema: su Linux senza portachiavi è disattivato.
- Non c'è conversione di valuta (come nell'app PHP): i totali sommano gli importi indipendentemente dalla valuta.
- Il passaggio di SQLite → MySQL come database principale non è ancora disponibile (serve uno schema MySQL e le migrazioni per il dialetto MySQL); l'architettura lo prevede.

### Note di 0.9.0
- **Recap con le crypto**: l'investito è *netto* per anno (può essere negativo se in un anno si vende più di quanto si compra) e il profitto è quello *non realizzato* delle posizioni aperte; il profitto realizzato di una posizione chiusa non è separato (come per gli investimenti): si legge dalla somma delle colonne. Dashboard e totali delle altre sezioni non cambiano. Il test E2E di F28 impone l'ordine Investimenti → Profitti, quindi Crypto sta dopo Profitti.
- **Colonne nascoste**: la tabella dei Conti non ha il menu (non richiesto). ETF e Crypto usano tabelle a colonne configurabili (`ColumnTable`); Spese/Entrate/Risparmi/Investimenti nascondono i campi di `listColumns`.
- **Conti**: la tabella non mostra più i flag, perciò il conto predefinito si vede solo nel form del conto.

### Note di 0.8.0
- **Prezzi crypto**: come per gli ETF si usa Yahoo Finance (endpoint non ufficiale, può cambiare o non rispondere). Il recupero è dietro `fetchYahooQuote`, quindi in futuro si può affiancare un altro fornitore (es. CoinGecko) senza toccare il resto. I test usano un servizio simulato (`MYBUDGETS_YAHOO_BASE`): **la rete reale non è stata provata** in questo ambiente.
- **Crypto e ETF**: l'ETF non è stato rifattorizzato; Crypto riusa solo il recupero prezzi, la finestra «Aggiorna prezzi» (ora generica, `PricesDialog`) e i componenti UI generici. Una futura unificazione delle due sezioni resta possibile.
- **Torta ETF con più tag**: scelta la divisione in parti uguali; l'alternativa (contare l'intero valore su ogni tag) farebbe superare il 100%.
- Il completamento usa le voci **dell'utente connesso**; non esiste un elenco condiviso.
- La data in cui il suggerimento di categoria propone qualcosa dipende solo dal nome (non dall'importo né dal conto).

### Note di 0.7.1
- Le dimensioni prima della modifica: un unico file da 516 kB (161 kB compresso). Ora: app ~93 kB, Chart.js ~204 kB, React ~219 kB (totale simile). In un'app desktop che si carica da disco non cambia la velocità percepita: serve a eliminare l'avviso e a tenere il codice dell'app separato dalle librerie.
- Non si è usato il caricamento «a richiesta» delle pagine (lazy loading) né si è alzato il limite dell'avviso: la prima soluzione aggiunge stati di caricamento senza benefici per un'app locale, la seconda nasconde soltanto il messaggio.

### Note di 0.7.0
- **Aggiornamento da 0.6.0**: la migrazione 5 è automatica (vedi §3). Se avevi operazioni ETF, restano visibili all'utente 3 (o al primo amministratore). `etf_prices` viene eliminata: le sue quotazioni non si recuperano (le due tabelle erano duplicate; fa fede `etf_price`).
- **Importazioni**: le operazioni ETF senza `userID` (database MySQL del PHP, vecchi CSV) vengono assegnate all'utente che importa se esiste tra gli utenti importati, altrimenti all'utente 3, altrimenti al primo utente. L'esportazione CSV del database ora ha 16 tabelle (senza `etf_prices`) e `etf.csv` contiene `userID`.
- **Posizioni aperte**: la tabella aggregata mostra solo i gruppi con quantità > 0; le posizioni chiuse e le vendite senza gli acquisti nel periodo restano nelle operazioni e nella vista «Raggruppate». Con un filtro di periodo il «capitale investito» è quello delle sole operazioni del periodo.
- **Rete**: il programma contatta Yahoo Finance solo quando si clicca «Aggiorna prezzi». Per i test l'indirizzo si può sostituire con la variabile d'ambiente `MYBUDGETS_YAHOO_BASE` (non serve in uso normale).
- La colonna delle azioni (✎ 🗑) delle tabelle che scorrono in orizzontale resta fissa a destra.

### Note di 0.6.0
- **Aggiornamento da 0.5.0:** nessuna migrazione dei dati. Cambiano solo l'ordine delle categorie (ora per id) e i colori dei grafici.
- I gruppi di categorie senza colore (o di tipo «Generico» senza colore) usano i colori predefiniti del loro tipo o un grigio neutro nel grafico delle Spese.
- La ricerca lavora sulle righe già lette (i dati sono pochi) per poter ignorare gli accenti, cosa che il `LIKE` di SQLite non fa. Una singola lettera come parola cerca come testo parziale (es. «b» compare in «bar» e «ottobre»).
- Nel grafico delle Spese le categorie «extra» sono tutte quelle con priorità diversa da 0; ogni livello di priorità oltre il primo è un rosso ancora più scuro.
- L'API è cambiata in modo compatibile: `listEntities`, `getSummary`, `getIncomeByYearCategory` ed `exportEntityCsv` accettano un parametro `search` opzionale; `getIncomeByYearCategory` restituisce ora le categorie con id (`categories: {id, name}[]`, `matrix[anno][idCategoria]`).

### Note di 0.5.0
- **Aggiornamento da 0.4.0:** nessuna migrazione dei dati; nessun backup finché non si imposta la cartella.
- Il ruolo si legge dalla colonna `user.role` (il primo account registrato è `admin`; gli altri `user`). Non c'è ancora modo di cambiarlo dall'interfaccia.
- Sorgente della copia: l'API di backup di `better-sqlite3`, eseguita nella coda delle operazioni del database, quindi senza intrecciarsi con scritture in corso.

### Note di 0.4.0
- **Primo avvio:** database vuoto → pagina di registrazione del primo account (amministratore). Aggiornando da 0.3.0 con dati esistenti, l'utente 3 compare in «Account esistenti senza password».
- **Sviluppo/test:** `MYBUDGETS_USER_ID=3` avvia l'app già connessa (crea l'utente se manca); i test end-to-end lo usano tranne quelli di accesso, che avviano istanze senza.
- La guardia sull'accesso sta nell'API del processo principale: l'interfaccia non può aggirarla.
- Valute dai default: nomi e tassi del file (es. «US Dollar», GBP 0.85); i tassi non sono ancora usati per convertire gli importi.

### Note di 0.3.0
- **Regole dell'importazione CSV del database:** colonne riconosciute per nome (senza distinguere maiuscole), colonne sconosciute o mancanti = errore (tranne `type` dei gruppi); interi, decimali (separatore: punto) e date (AAAA-MM-GG, con ora per i timestamp) vengono verificati; max 20 errori mostrati. Le tabelle si sostituiscono con id conservati.
- **Protezioni:** sostituire `user`, `categorygroup` o `transaction` senza le tabelle che verrebbero eliminate a cascata (es. account/spese/entrate, category, transactionentry) è rifiutato; sostituire una tabella ancora usata da tabelle non selezionate è rifiutato. In entrambi i casi non cambia nulla.
- **Sicurezza:** l'esportazione di `user` include le password cifrate (avviso in interfaccia). I nomi file scritti sono limitati a `tabella.csv`.
- Il formato dell'esportazione CSV delle spese non è più quello dell'app PHP (ora come le altre esportazioni, con periodo e nomi leggibili); l'importazione resta compatibile con entrambi perché riconosce le colonne per nome.
- Il tipo di un gruppo si può cambiare in Anagrafiche: i record già esistenti non vengono ricontrollati (restano com'erano).

### Note di 0.2.0
- L'altezza a 10 righe vale per tutte le tabelle generate dall'app (Entrate, Spese, Risparmi, Investimenti, Conti, Trasferimenti, Anagrafiche) più Recap e Patrimonio; la tabella dei movimenti di un conto e le tabelle di riepilogo non sono limitate.
- Il tema è una preferenza della finestra (localStorage), non dei dati: non dipende dall'utente.

- **ETF**: i prezzi vengono da un servizio non ufficiale (può cambiare o limitare le richieste); tutti gli importi si considerano in euro (nessuna conversione di valuta: `cambio` è solo un'informazione); non c'è il costo medio con profitti realizzati (una vendita riduce l'investito del suo totale netto); il valore delle posizioni senza quotazione usa il prezzo medio di acquisto.

## 8. Vincoli
- Interfaccia e messaggi in italiano.
- Identificatori in inglese; commenti e docstring in italiano.
- Test automatici a copertura delle specifiche; eseguiti prima di ogni consegna.
- Versionamento semantico, con `CHANGELOG.md`.
