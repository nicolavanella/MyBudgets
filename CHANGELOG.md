# Changelog

Formato basato su [Keep a Changelog](https://keepachangelog.com/it/1.1.0/), versionamento [semantico](https://semver.org/lang/it/).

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
