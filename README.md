# myBudgets — versione Electron

App desktop per la gestione del budget personale (entrate, spese, risparmi, investimenti, conti, patrimonio).
Porting dell'app PHP originale, con modifica/cancellazione dei dati. Specifiche in [SPEC.md](SPEC.md), storia in [CHANGELOG.md](CHANGELOG.md).

## Requisiti
Node.js 22 o superiore e npm.

## Avvio
```bash
npm install
npm start          # compila e avvia l'app
```
Il database SQLite si trova nella cartella dati dell'app (visibile in *Impostazioni → Informazioni*).
Al primo avvio è vuoto: crea prima gruppi e categorie in *Anagrafiche* e un conto in *Conti*,
oppure importa i dati esistenti da *Impostazioni → Importa da MySQL*.

## Funzioni principali
Home, Entrate, Spese, Risparmi, Investimenti, Conti (con movimenti e trasferimenti), Recap, Patrimonio, Anagrafiche, Impostazioni.
- Tema **Automatico / Chiaro / Scuro** dal selettore in alto a destra.
- Pulsante **Esporta CSV** su Spese, Entrate, Risparmi, Investimenti, Conti e Trasferimenti (rispetta il periodo selezionato); **Importa CSV** nella pagina Spese.
- **Ordinamento**: clic sul titolo di una colonna (crescente, decrescente, originale).
- **Categorie per tipo**: i gruppi in *Anagrafiche* hanno un tipo (Entrata, Spesa, Risparmio, Investimento, Generico) e i form mostrano solo le categorie adatte.
- **Impostazioni → Esporta/Importa database (CSV)**: un file CSV per tabella in una cartella, con scelta delle tabelle.
- Le tabelle mostrano al massimo 10 righe, poi scorrono.

## Configurazione
| Variabile / file | Effetto |
|---|---|
| `MYBUDGETS_USER_ID` | utente corrente (priorità massima) |
| `config.json` nella cartella dati: `{ "currentUserId": 3 }` | utente corrente |
| `MYBUDGETS_DB` | percorso alternativo del file SQLite |
Default: utente 3 (come nell'app PHP).

## Sviluppo
```bash
npm run dev:renderer     # server Vite dell'interfaccia (porta 5173)
npm run build:main       # compila il processo principale
# poi, con VITE_DEV_SERVER_URL=http://localhost:5173 :  npx electron .
npm run typecheck
```

## Test
```bash
npm test                 # unitari e integrazione (Vitest)
npm run test:e2e         # end-to-end sull'app Electron (Playwright); su Linux senza display: xvfb-run -a npm run test:e2e
npm run test:all         # typecheck + unitari + e2e
```

## Struttura
```
src/shared/     metadati delle entità, tipi, contratto API (condivisi)
src/main/       processo principale: API, repository, adattatori DB, migrazioni, servizi
src/renderer/   interfaccia React
tests/          unitari e integrazione      e2e/   end-to-end
```

## Passare a MySQL / importare da MySQL
- **Importare**: *Impostazioni → Importa da MySQL* (host, porta, utente, password, database). La sorgente è solo letta; i dati dell'app vengono sostituiti.
  Richiede il modulo opzionale `mysql2` (`npm install mysql2`, già presente come dipendenza opzionale).
- **Usare MySQL come database principale**: i repository usano solo l'interfaccia `Database` (`src/main/db/database.ts`)
  e SQL portabile; esiste già `MysqlDatabase`. Mancano lo schema MySQL e la scelta del database da configurazione.
