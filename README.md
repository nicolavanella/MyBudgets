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
Il database SQLite si trova nella cartella dati dell'app (visibile in *Impostazioni → Info*).
Al primo avvio è vuoto: crea prima gruppi e categorie in *Anagrafiche* e un conto in *Conti*,
oppure importa i dati esistenti da CSV in *Impostazioni → Esporta/Importa database (CSV)*.

## Funzioni principali
Home, Entrate, Spese, Risparmi, Investimenti, Conti (con movimenti e trasferimenti), Recap, Patrimonio, Anagrafiche, Impostazioni.
- Tema **Automatico / Chiaro / Scuro** dal selettore in alto a destra.
- Pulsante **Esporta CSV** su Spese, Entrate, Risparmi, Investimenti, Conti e Trasferimenti (rispetta il periodo selezionato); **Importa CSV** nella pagina Spese.
- **Ordinamento**: clic sul titolo di una colonna (crescente, decrescente, originale).
- **Ricerca** (Spese, Entrate, Risparmi, Investimenti): casella accanto ai filtri Mese/Anno; cerca in nome, descrizione, categoria, data, conto e tag, ignorando maiuscole e accenti; tutte le parole devono comparire. Restringe tabella, totale, riepiloghi, grafici ed esportazione.
- **Colori dei grafici**: vengono dal colore dei gruppi di categorie (modificabile in Anagrafiche, formato `#RRGGBB`).
- **Categorie per tipo**: i gruppi in *Anagrafiche* hanno un tipo (Entrata, Spesa, Risparmio, Investimento, Generico) e i form mostrano solo le categorie adatte.
- **Impostazioni → Esporta/Importa database (CSV)**: un file CSV per tabella in una cartella, con scelta delle tabelle.
- Le tabelle mostrano al massimo 10 righe, poi scorrono.

## ETF
Dal menu **Investimenti ▾ → ETF**: recap, posizioni aperte (per ISIN, broker e tag), operazioni (elenco o raggruppate) e filtro Data/ricerca come nelle altre sezioni.
- **Nuova operazione**: ISIN, strumento, broker, data, acquisto/vendita, prezzo, quantità, commissione, tag. Il totale di una vendita è il netto incassato (importo − commissione). Le vendite riducono quantità e investito.
- **Aggiorna prezzi**: recupera le quotazioni da Yahoo Finance (servizio non ufficiale) e le mostra in anteprima: puoi correggere ticker, prezzo e data, riprovare e salvare. I ticker si salvano nel database; per alcuni ISIN c'è già un suggerimento. Il programma contatta internet solo quando clicchi il pulsante. I prezzi sono comuni a tutti gli utenti, le operazioni sono per utente.
- Senza quotazione il valore usa il prezzo medio di acquisto («prezzo medio»); una quotazione di oltre 7 giorni è segnalata come «vecchia». Gli importi sono in euro.
- **Grafici** (in fondo alla pagina, sotto le operazioni): barre con investito e valore attuale per ogni posizione e torta con la distribuzione per tag (tag separati da virgola; con più tag il valore si divide in parti uguali). Seguono filtro Data e ricerca.

## Crypto
Dal menu **Investimenti ▾ → Crypto**: stessa struttura degli ETF (recap, posizioni, operazioni, filtro Data/ricerca, esportazione CSV).
- **Nuova operazione**: data, acquisto/vendita, simbolo (es. BTC), nome, piattaforma (facoltativa), prezzo, quantità (fino a 8 decimali), commissione, tag.
- **Aggiorna prezzi**: anteprima da Yahoo Finance con ticker del tipo `BTC-EUR` (solo quotazioni in euro), modificabile prima di salvare. Il programma contatta internet solo quando clicchi il pulsante.
- **Grafici** sotto le operazioni: barre investito/valore e torta per crypto o per tag.
- Le crypto entrano nel **Recap** (colonne Crypto e Crypto %, profitti inclusi, Patrimonio) e precompilano il campo Crypto della pagina **Patrimonio**; non nei totali della Dashboard.

## Spese ed Entrate: comodità di inserimento
- **Completamento automatico**: scrivendo Nome o Descrizione compaiono le voci già usate; scegliendo un nome noto si propongono la categoria più usata e l'ultima descrizione (modificabili).
- **Tipologia dei conti**: nel form del Conto scegli, per Entrate, Spese, Risparmi e Investimenti, se il conto è *Non usato*, *Usato* o *Predefinito*. Nei form «Nuova …» compaiono solo i conti della tipologia e quello predefinito è preselezionato.
- **Colonne**: il menu «Colonne», dopo la barra di ricerca, mostra o nasconde le colonne di Entrate, Spese, Risparmi, Investimenti, ETF e Crypto (scelta salvata per utente; nelle Entrate Note e Tag sono nascoste all'inizio).

## Accesso
Al primo avvio con database vuoto si parte dalla **registrazione**: il primo account diventa amministratore.
Dopo si entra con nome utente (o email) e password; «Resta connesso» ricorda l'accesso per 30 giorni (se il sistema permette di cifrarlo).
Se aggiorni da una versione precedente, i dati dell'utente 3 compaiono in «Account esistenti senza password»: imposta una password e restano tuoi.
Ogni utente vede solo i propri dati; gruppi, categorie e valute sono condivisi. Il login non cifra il file del database.

## Profilo, permessi e backup
- **Profilo:** clicca il tuo nome utente in alto per modificare nome utente, nome completo ed email e per cambiare la password.
- **Amministratori:** il primo account registrato (o un account esistente con ruolo `admin`) può usare le funzioni sull'intero database: backup, esporta/importa database, elenco delle tabelle e Reset. Se nel database non c'è alcun amministratore, sono aperte a tutti.
- **Backup automatico** (Impostazioni → Backup automatico): scegli una cartella e attiva la casella; alla chiusura dell'app viene salvata una copia completa del database (`mybudgets-backup-AAAA-MM-GG_HHMMSS.sqlite`), massimo 10 copie (poi la più vecchia viene sostituita). I backup **non sono cifrati** e contengono i dati di tutti gli utenti: conservali in un posto sicuro (una cartella sincronizzata con il cloud è comoda, ma valuta la riservatezza).
  Per ripristinare un backup: chiudi l'app e sostituisci il file `mybudgets.sqlite` (percorso in Impostazioni → Informazioni) con la copia, rinominandola.

## Dati di default
Al primo avvio (e solo allora) vengono caricati valute, gruppi e categorie da `resources/defaults/*.csv` (stesso formato dell'importazione del database), senza toccare dati già presenti.

## Configurazione
| Variabile | Effetto |
|---|---|
| `MYBUDGETS_DB` | percorso alternativo del file SQLite |
| `MYBUDGETS_USER_ID` | **solo sviluppo/test**: avvia l'app già connessa come questo utente (lo crea se manca) |
| `MYBUDGETS_YAHOO_BASE` | **solo test**: indirizzo del servizio prezzi al posto di Yahoo Finance |

## Installer
```bash
npm run dist:win     # installer NSIS (.exe)        - da Windows (da Linux serve Wine)
npm run dist:mac     # .dmg (x64 e arm64)           - solo da macOS
npm run dist:linux   # AppImage e .deb (x64)        - da Linux
npm run pack         # solo cartella non impacchettata, per provare
```
I file escono in `release/`. Senza certificati i pacchetti **non sono firmati** (Windows mostra SmartScreen, macOS chiede l'approvazione manuale);
per firmare imposta `CSC_LINK`/`CSC_KEY_PASSWORD` (e per il Mac le variabili `APPLE_*`) e avvia con `SIGN=1`.
Il flusso `.github/workflows/build.yml` costruisce i tre pacchetti su GitHub (artefatti ad ogni push, Release sui tag `v*`).
Prima di distribuire: sostituisci l'icona (`build/icon.png`, almeno 512×512), `appId`, autore/email e `homepage` in `package.json`.
Prova di fumo sul pacchetto: `MYBUDGETS_PACKAGED=release/linux-unpacked/mybudgets xvfb-run -a npm run test:packaged`.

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

## Risparmi: grafici
Sotto la tabella: una **torta** per nome o per conto (segue filtro Data e ricerca) e **barre a coppie per anno** con il risparmiato nell'anno e il totale con gli anni precedenti.

## Analisi
Dal menu **Analisi** (dopo Anagrafiche) scrivi una query SQL di sola lettura (SELECT o WITH; Ctrl+Invio per eseguire) e vedi i risultati in tabella. **Esporta CSV** salva i risultati, **Salva query** / **Carica query** gestiscono le tue query con un nome. Il riquadro «Tabelle e colonne» elenca cosa puoi interrogare.
> Attenzione: la query vede tutte le tabelle del database, compresi i dati degli altri utenti.

## Impostazioni
Divise in schede (le ultime tre per gli amministratori):
- **Info**: icona, nome, versione, descrizione, autore, tecnologie usate, licenza (link al testo del file `LICENSE`), utente e database.
- **Backup automatico** e **Esporta/Importa database (CSV)**.
- **Database**: elenco delle tabelle con il numero di elementi e pulsante **Reset**, che ricrea il database da zero (cancella tutto, utenti compresi, dopo aver salvato una copia del file e chiesto di scrivere RESET).

## Anagrafiche
In ordine: Gruppi di categorie, Categorie, **Valute**, Pagatori e **app_settings**. Le valute si aggiungono e si modificano (il codice no); una valuta in uso non si elimina. **app_settings** (solo amministratori) contiene anche le **colonne nascoste di default** di ogni sezione (`columns.default:…`), che si cambiano spuntando le colonne.

## Investimenti e Conti
- **Investimenti**: sotto la tabella una torta per nome o per conto e barre per anno (investito nell'anno e totale con gli anni precedenti).
- **Filtro Anno**: parte dal primo anno in cui hai una voce e arriva a un anno nel futuro.
- **Conti**: barra di ricerca (nome, banca, IBAN, BIC/SWIFT…) e menu «Colonne».
- **Recap**: la tabella parte dall'anno più recente.

## Sicurezza e dipendenze
- `npm run audit:prod` controlla le vulnerabilità delle dipendenze che finiscono nell'applicazione (deve dare 0). `npm audit` e `npm outdated` mostrano anche gli strumenti di sviluppo.
- La finestra dell'app non apre nuove finestre, non naviga fuori dalla propria pagina e non concede permessi del browser.
