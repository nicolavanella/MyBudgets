# Changelog

Formato basato su [Keep a Changelog](https://keepachangelog.com/it/1.1.0/), versionamento [semantico](https://semver.org/lang/it/).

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
