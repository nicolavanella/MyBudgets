# SPEC — myBudgets (versione Electron)

**Versione specifiche:** 0.4 — allineata al rilascio 0.2.0 dell'app
**Data:** 2026-11-08

## 1. Obiettivo
Replicare in un'app desktop Electron le funzionalità dell'app PHP (myBudgets-PHP),
aggiungendo modifica e cancellazione, per poi migliorarla e svilupparne di nuove.

- **Fase 1 (rilascio 0.1.0, completata):** parità funzionale (escluso ETF) + CRUD completo.
- **Rilascio 0.2.0:** leggibilità delle tabelle, tema chiaro/scuro, esportazione CSV delle entità.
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
| F7 | Recap | `recap.php` | Riepilogo annuale con percentuali e grafico | ✅ |
| F8 | Patrimonio | `wealth.php` | Salvataggio annuale con min/max storici, elenco | ✅ |
| F9 | Import/Export CSV delle spese | `import_process.php`, `export_process.php` | Export/import delle spese (da Impostazioni, formato dell'app PHP) | ✅ |
| F10 | Modifica e cancellazione | — (nuovo) | Update/Delete per conti, trasferimenti, spese, entrate, risparmi, investimenti, patrimonio, categorie, gruppi, pagatori | ✅ |
| F11 | Utente corrente configurabile | — (nuovo) | `UserContext` unica sorgente di `userID` (default 3; env `MYBUDGETS_USER_ID` o `config.json`) | ✅ |
| F12 | Importazione da MySQL | — (nuovo) | Copia in SQLite di tutti i dati del DB MySQL, preservando gli id | ✅ (vedi §7) |
| F13 | Esportazione CSV delle entità | — (nuovo, 0.2.0) | Pulsante «Esporta CSV» su Entrate, Risparmi, Investimenti, Conti e Trasferimenti. File con `id` + tutti i campi + colonne con i **nomi** leggibili (categoria, conto, pagatore); per i Conti anche `currentAmount`. Rispetta il periodo selezionato nella pagina (per Conti e Trasferimenti, privi di filtro, esporta tutto). Nome file `entrate-AAAA-MM-GG.csv`, UTF-8 con BOM | ✅ |
| F14 | Tema chiaro/scuro | — (nuovo, 0.2.0) | Selettore Automatico (segue il sistema) / Chiaro / Scuro in testata; scelta ricordata; vale per pagine, tabelle, finestre e grafici (ridisegnati) | ✅ |
| F15 | Leggibilità delle tabelle | — (nuovo, 0.2.0) | Titoli allineati ai valori (numeri e importi a destra), righe alternate, altezza massima di intestazione + 10 righe con scorrimento e intestazione fissa; testi lunghi su una riga con puntini e testo completo nel tooltip | ✅ |

### 2.2 Fuori ambito (rimandato)
- Sezione ETF (`etf*.php`, `addEtf.php`, `updateEtfPrices.php`, `testYahoo.php`, `prezzi_storici.json`).
  Le tabelle `etf`, `etf_price`, `etf_prices` sono create e importate da MySQL, senza interfaccia.
- Login/autenticazione (predisposto da F11).
- Tabelle `transaction` / `transactionentry` (partita doppia, quasi inutilizzate nell'app PHP): create e importate, senza interfaccia.

## 3. Modello dati
Schema SQLite v1 = replica del dump MySQL `Dump20261001` (stessi nomi di tabelle e colonne):
`user`, `account`, `accounttransfer`, `category`, `categorygroup`, `currency`, `expense`, `income`,
`investment`, `saving`, `payers`, `wealth`, `transaction`, `transactionentry`, `etf`, `etf_price`, `etf_prices`
+ `schema_migrations` (stato delle migrazioni).

Conversioni di tipo: DECIMAL→REAL (importi arrotondati a 2 decimali in scrittura e in lettura),
date/datetime→TEXT ('AAAA-MM-GG[ HH:MM:SS]'), tinyint(1)→INTEGER, ENUM→TEXT con CHECK.
Le chiavi esterne sono attive e identiche al dump. `modifiedAt` è aggiornato dal codice (SQLite non ha ON UPDATE).
Migrazione 2: valute di base (EUR, USD, GBP, CHF).

## 4. Anomalie dell'app PHP e decisioni
| # | Anomalia | Decisione |
|---|----------|-----------|
| 1 | `userID = 3` fisso | Gestito da F11 |
| 2 | Query per interpolazione di stringhe | Corretto: solo query parametrizzate |
| 3 | Credenziali DB in chiaro | Corretto: MySQL solo per l'import, credenziali inserite a runtime e mai salvate |
| 4 | Nessuna modifica/cancellazione | Gestito da F10 |
| 5–10 | Tabelle/pagine ETF duplicate, colonne in italiano, Yahoo non ufficiale | Rimandato (ETF) |
| 6 | `transaction`/`transactionentry` inutilizzate | Schema mantenuto, nessuna UI |
| 7 | FK mancanti (`payers.userID`, `income/saving/investment.categoryID`, `income.payerID`) | **Decisione presa:** schema identico al dump (nessuna FK aggiunta); i controlli di esistenza sono fatti dal codice in scrittura. Da rivalutare in Fase 2 |
| 11 | Import CSV: `Id` usato come `userID`, colonne per posizione | Corretto: colonne per nome, `Id`/`userID` ignorati, tutto-o-niente |
| 12 | Incoerenza: la dashboard somma `investedAmount`, il recap `currentValue` | Mantenuta per parità funzionale; da decidere in Fase 2 |
| 13 | `wealth.php` precompilava valori fittizi (cash, crypto…) | Rimossi: i campi partono vuoti |
| 14 | Recap: riga con anno nullo per investimenti senza data | Corretto: esclusa |

## 5. Stack tecnologico (confermato)
- **Electron** 45 + **TypeScript** 7 (Node 22+ per gli strumenti)
- Interfaccia: **React** 19 + **Vite** 8, **Chart.js** 4 (grafici)
- Database: **SQLite** via `better-sqlite3` 13 (binari N-API precompilati: nessuna ricompilazione per Electron)
- Accesso al DB: **repository con adattatori scritti a mano** (interfaccia `Database` + `Dialect`), senza ORM né query builder
- MySQL: `mysql2` come dipendenza **opzionale**, usata solo da `MysqlDatabase`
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

## 7. Limiti noti del rilascio 0.1.0
- `MysqlDatabase` (e quindi F12 contro un server reale) **non è stato provato** su un server MySQL: la logica di copia è testata con una sorgente simulata, ma la connessione reale va verificata dall'utente.
- E2E eseguiti su Linux (Xvfb); su Windows non ancora provati.
- Nessun installer/pacchetto distribuibile (solo `npm start`).
- Non c'è conversione di valuta (come nell'app PHP): i totali sommano gli importi indipendentemente dalla valuta.
- Il passaggio di SQLite → MySQL come database principale non è ancora disponibile (serve uno schema MySQL e le migrazioni per il dialetto MySQL); l'architettura lo prevede.

### Note di 0.2.0
- L'altezza a 10 righe vale per tutte le tabelle generate dall'app (Entrate, Spese, Risparmi, Investimenti, Conti, Trasferimenti, Anagrafiche) più Recap e Patrimonio; la tabella dei movimenti di un conto e le tabelle di riepilogo non sono limitate.
- Le Spese non hanno il pulsante «Esporta CSV» nella tabella: restano esportabili da Impostazioni, nel formato dell'app PHP (compatibile con l'import).
- Il tema è una preferenza della finestra (localStorage), non dei dati: non dipende dall'utente.

## 8. Vincoli
- Interfaccia e messaggi in italiano.
- Identificatori in inglese; commenti e docstring in italiano.
- Test automatici a copertura delle specifiche; eseguiti prima di ogni consegna.
- Versionamento semantico, con `CHANGELOG.md`.
