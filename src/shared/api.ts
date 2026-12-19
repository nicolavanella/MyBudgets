import type { EntityKey } from './entities';
import type {
  AppSettingRow, ColumnPreferencesResult, CurrencyRow, InvestmentsCharts,
  AnalysisResult, AnalysisSchemaTable, SavedQuery, SavingsCharts,
  CryptoOperation, CryptoOperationInput, CryptoOverview, CryptoPriceFetchRow, CryptoPriceSaveInput, EntrySuggestions,
  EtfOperation, EtfOperationInput, EtfOverview, EtfPriceFetchRow, EtfPriceSaveInput,
  AuthState, BackupLastRun, BackupSettings, ChangePasswordInput, ClaimInput, LoginInput, ProfileInput, PublicUser, RegisterInput,
  AccountMovement, AccountWithBalance, AppInfo, CsvExportResult, CsvFile, CsvImportResult,
  DashboardData, DatabaseCsvExport, DatabaseCsvInspection, DatabaseImportResult, DatabaseResetResult, DatabaseTableInfo, IncomeByYearCategory, Lookups,
  Period, RecapRow, Row, SummaryData, WealthRow,
} from './types';

/**
 * Contratto dell'API esposta dal processo principale all'interfaccia.
 * Il main lo implementa (controllo a compile-time), la UI lo usa tramite proxy.
 */
export interface ApiContract {
  appInfo(): Promise<AppInfo>;
  getLookups(): Promise<Lookups>;

  /** `search`: testo libero (solo Spese, Entrate, Risparmi, Investimenti), vedi `repositories/search.ts`. */
  listEntities(key: EntityKey, period?: Period, search?: string): Promise<Row[]>;
  createEntity(key: EntityKey, data: Row): Promise<Row>;
  updateEntity(key: EntityKey, id: number, data: Row): Promise<Row>;
  deleteEntity(key: EntityKey, id: number): Promise<void>;

  /** Nomi, descrizioni e categorie già usati nelle spese o nelle entrate dell'utente (completamento automatico del form). */
  getEntrySuggestions(kind: 'expense' | 'income'): Promise<EntrySuggestions>;

  /** Colonne nascoste in vigore in una sezione: la scelta dell'utente oppure i predefiniti (`app_settings`). */
  getColumnPreferences(section: string): Promise<ColumnPreferencesResult>;
  /** Salva le colonne nascoste di una sezione; `null` ripristina i predefiniti. */
  saveColumnPreferences(section: string, hidden: string[] | null): Promise<void>;

  /** Dati dei grafici di Risparmi: torte (per nome, per conto) dalle voci filtrate, barre per anno da tutte. */
  getSavingsCharts(period?: Period, search?: string): Promise<SavingsCharts>;

  /** Dati dei grafici di Investimenti (sull'importo investito): torte per nome/conto dalle voci filtrate, barre per anno da tutte. */
  getInvestmentsCharts(period?: Period, search?: string): Promise<InvestmentsCharts>;

  /** Anagrafica valute (tabella `currency`). */
  listCurrencies(): Promise<CurrencyRow[]>;
  createCurrency(input: { code: string; name: string; symbol?: string }): Promise<CurrencyRow>;
  updateCurrency(code: string, input: { name: string; symbol?: string }): Promise<CurrencyRow>;
  deleteCurrency(code: string): Promise<void>;

  /** Tabella `app_settings` (solo amministratori): righe, modifica del valore, eliminazione. */
  listAppSettings(): Promise<AppSettingRow[]>;
  updateAppSetting(key: string, value: string): Promise<AppSettingRow>;
  deleteAppSetting(key: string): Promise<void>;

  /** Analisi: esegue una query SQL di SOLA LETTURA sul database (vede i dati di tutti gli utenti). */
  runAnalysisQuery(sql: string): Promise<AnalysisResult>;
  /** Analisi: esporta in CSV i risultati della query (fino a 100.000 righe). */
  exportAnalysisCsv(sql: string): Promise<CsvExportResult>;
  /** Analisi: tabelle e colonne del database. */
  getAnalysisSchema(): Promise<AnalysisSchemaTable[]>;
  listSavedQueries(): Promise<SavedQuery[]>;
  /** Salva la query con un nome (stesso nome = sostituisce). */
  saveQuery(name: string, sql: string): Promise<SavedQuery>;
  deleteSavedQuery(id: number): Promise<void>;

  /** Primo anno in cui l'utente ha una voce (entrate, spese, risparmi, investimenti); `null` se non ne ha. */
  getFirstEntryYear(): Promise<number | null>;

  /** Solo amministratori: tutte le tabelle del database con il numero di righe. */
  getDatabaseOverview(): Promise<DatabaseTableInfo[]>;
  /** Solo amministratori: ricrea il database da zero (copia di sicurezza, schema nuovo, dati di default). `confirmation` deve essere «RESET». */
  resetDatabase(confirmation: string): Promise<DatabaseResetResult>;

  getDashboard(period: Period): Promise<DashboardData>;
  getAccountsWithBalance(search?: string): Promise<AccountWithBalance[]>;
  getAccountMovements(accountId: number): Promise<AccountMovement[]>;
  getSummary(kind: 'expense' | 'income', period: Period, search?: string): Promise<SummaryData>;
  getIncomeByYearCategory(search?: string): Promise<IncomeByYearCategory>;
  getRecap(): Promise<RecapRow[]>;

  listWealth(): Promise<WealthRow[]>;
  saveWealthSnapshot(year: number, amount: number): Promise<WealthRow>;
  updateWealth(year: number, data: Partial<Omit<WealthRow, 'userID' | 'year'>>): Promise<WealthRow>;
  deleteWealth(year: number): Promise<void>;

  /** Esporta Spese, Entrate, Risparmi, Investimenti, Conti o Trasferimenti (con nomi leggibili). */
  exportEntityCsv(key: EntityKey, period?: Period, search?: string): Promise<CsvExportResult>;
  importExpensesCsv(text: string): Promise<CsvImportResult>;

  /** Tabelle del database con il numero di righe (per la scelta di cosa esportare). */
  listDatabaseTables(): Promise<DatabaseTableInfo[]>;
  /** Esporta le tabelle indicate come file CSV (uno per tabella, colonne grezze con gli id). */
  exportDatabaseCsv(tables: string[]): Promise<DatabaseCsvExport>;
  /** Controlla i CSV di una cartella (intestazioni e valori) senza modificare nulla. */
  inspectDatabaseCsv(files: CsvFile[]): Promise<DatabaseCsvInspection>;
  /** Sostituisce il contenuto delle tabelle indicate con quello dei CSV (tutto o niente). */
  importDatabaseCsv(files: CsvFile[], tables: string[]): Promise<DatabaseImportResult>;

  /** ETF: recap, posizioni, gruppi e operazioni dell'utente nel periodo, eventualmente ristretti da una ricerca. */
  getEtfOverview(period?: Period, search?: string): Promise<EtfOverview>;
  createEtfOperation(input: EtfOperationInput): Promise<EtfOperation>;
  updateEtfOperation(id: number, input: EtfOperationInput): Promise<EtfOperation>;
  deleteEtfOperation(id: number): Promise<void>;
  /** Recupera i prezzi da Yahoo Finance (anteprima, non salva). `symbols` sostituisce i ticker per questa richiesta. */
  fetchEtfPrices(symbols?: Record<string, string>): Promise<EtfPriceFetchRow[]>;
  /** Salva prezzi e ticker in `etf_price`; restituisce quanti ETF sono stati aggiornati. */
  saveEtfPrices(rows: EtfPriceSaveInput[]): Promise<number>;
  /** Esporta le operazioni oppure i gruppi (come la vista scelta) rispettando periodo e ricerca. */
  exportEtfCsv(view: 'operations' | 'groups', period?: Period, search?: string): Promise<CsvExportResult>;

  /** Crypto: recap, posizioni, gruppi e operazioni dell'utente nel periodo, eventualmente ristretti da una ricerca. */
  getCryptoOverview(period?: Period, search?: string): Promise<CryptoOverview>;
  createCryptoOperation(input: CryptoOperationInput): Promise<CryptoOperation>;
  updateCryptoOperation(id: number, input: CryptoOperationInput): Promise<CryptoOperation>;
  deleteCryptoOperation(id: number): Promise<void>;
  /** Recupera i prezzi da Yahoo Finance (anteprima, non salva). `tickers` sostituisce i ticker (per simbolo) per questa richiesta. */
  fetchCryptoPrices(tickers?: Record<string, string>): Promise<CryptoPriceFetchRow[]>;
  /** Salva prezzi e ticker in `crypto_price`; restituisce quante crypto sono state aggiornate. */
  saveCryptoPrices(rows: CryptoPriceSaveInput[]): Promise<number>;
  /** Esporta le operazioni oppure i gruppi (come la vista scelta) rispettando periodo e ricerca. */
  exportCryptoCsv(view: 'operations' | 'groups', period?: Period, search?: string): Promise<CsvExportResult>;

  /** Impostazioni e stato dei backup automatici (solo amministratori). */
  getBackupSettings(): Promise<BackupSettings>;
  /** Imposta cartella e attivazione del backup automatico alla chiusura (solo amministratori). */
  saveBackupSettings(input: { folder: string | null; enabled: boolean }): Promise<BackupSettings>;
  /** Esegue subito un backup nella cartella impostata (solo amministratori). */
  runBackupNow(): Promise<BackupLastRun>;
}

/** Accesso e registrazione: le uniche chiamate consentite senza essere connessi. */
export interface AuthApiContract {
  getAuthState(): Promise<AuthState>;
  /** Crea un nuovo utente e lo connette. */
  register(input: RegisterInput): Promise<PublicUser>;
  login(input: LoginInput): Promise<PublicUser>;
  /** Imposta la password di un account che non ne ha una utilizzabile e lo connette. */
  claimAccount(input: ClaimInput): Promise<PublicUser>;
  logout(): Promise<void>;
  /** Modifica nome utente, nome completo ed email dell'utente connesso. */
  updateProfile(input: ProfileInput): Promise<PublicUser>;
  /** Cambia la password dell'utente connesso (richiede quella attuale). */
  changePassword(input: ChangePasswordInput): Promise<void>;
}

/** L'API completa vista dall'interfaccia. */
export type AppApi = ApiContract & AuthApiContract;


/** Messaggio dell'errore UNAUTHENTICATED: l'interfaccia lo riconosce per tornare alla pagina di accesso. */
export const AUTH_REQUIRED_MESSAGE = 'Accesso richiesto';

/** Codici di errore di dominio, propagati fino all'interfaccia. */
export type ApiErrorCode = 'VALIDATION' | 'NOT_FOUND' | 'IN_USE' | 'IMPORT' | 'INTERNAL' | 'UNAUTHENTICATED' | 'AUTH' | 'FORBIDDEN' | 'BACKUP';
