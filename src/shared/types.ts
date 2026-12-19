/** Tipi condivisi tra processo principale e interfaccia. */

export type Row = Record<string, unknown>;

export type PeriodFilter = 'month' | 'year' | 'all';

/** Periodo di analisi: mese+anno, solo anno oppure tutto. */
export interface Period {
  filter: PeriodFilter;
  month: number; // 1-12
  year: number;
}

import type { CategoryType } from './categoryTypes';

export interface Lookups {
  accounts: { id: number; name: string; currency: string; isDefaultIncome: number; isDefaultExpense: number; isDefaultSaving: number; isDefaultInvestment: number; useForIncome: number; useForExpense: number; useForSaving: number; useForInvestment: number }[];
  categories: { id: number; name: string; groupID: number; groupName: string; groupType: CategoryType; groupColor: string | null; priority: number }[];
  categoryGroups: { id: number; name: string; type: CategoryType; color: string | null }[];
  payers: { id: number; name: string }[];
  currencies: { code: string; name: string; symbol: string | null }[];
}

export interface AppInfo {
  version: string;
  userId: number;
  username: string;
  dbPath: string;
  /** Versioni delle tecnologie in uso (dal processo principale); «—» se non disponibili. */
  runtime: { electron: string; chrome: string; node: string; sqlite: string };
}

export interface DashboardData {
  totals: { income: number; expense: number; saving: number; investment: number };
  /** Andamento mensile dell'anno del periodo: 12 valori per serie. */
  monthly: { income: number[]; expense: number[]; saving: number[]; investment: number[] };
}

export interface AccountWithBalance extends Row {
  id: number;
  name: string;
  currency: string;
  start_amount: number;
  currentAmount: number;
}

export type MovementKind = 'income' | 'expense' | 'transferIn' | 'transferOut';

export interface AccountMovement {
  kind: MovementKind;
  id: number;
  date: string;
  name: string;
  description: string | null;
  /** Importo con segno: positivo = entrata sul conto, negativo = uscita. */
  signedAmount: number;
}

export interface SummaryLine {
  count: number;
  amount: number;
  avgPerMonth: number;
  pct: number;
}

export interface SummaryData {
  count: number;
  total: number;
  months: number;
  byCategory: (SummaryLine & { categoryID: number; categoryName: string; categoryPriority: number })[];
  byPriority: { principali: SummaryLine; extra: SummaryLine };
}

export interface IncomeByYearCategory {
  years: number[];
  /** Categorie presenti nei dati, in ordine di id. */
  categories: { id: number; name: string }[];
  /** matrix[anno][id categoria] = totale */
  matrix: Record<string, Record<string, number>>;
}

export interface RecapRow {
  year: number;
  totalIncome: number;
  incomePriority0: number;
  incomeOther: number;
  totalExpense: number;
  expensePriority0: number;
  expensePriority1: number;
  totalSaving: number;
  /** Somma di `investedAmount` degli investimenti iniziati nell'anno. */
  totalInvestment: number;
  /** Crypto: investito netto dell'anno (acquisti − vendite per anno dell'operazione). */
  totalCrypto: number;
  /** Profitti: `currentValue - investedAmount` degli investimenti (0 se il valore attuale manca) + P/L delle posizioni crypto aperte (anno della prima operazione del gruppo). */
  totalProfit: number;
  /** Risparmi + Investimenti + Crypto + Profitti. */
  totalWealth: number;
  expensePct: number;
  savingPct: number;
  investmentPct: number;
  cryptoPct: number;
  savingRate: number;
}

export interface WealthRow {
  userID: number;
  year: number;
  amount: number;
  min_amount: number;
  max_amount: number;
  moved_money: number;
}

export interface CsvImportResult {
  imported: number;
  errors: { line: number; message: string }[];
}

export interface CsvExportResult {
  csv: string;
  count: number;
  suggestedName: string;
}

/** Esito del Reset del database. */
export interface DatabaseResetResult {
  /** Copia di sicurezza creata prima del Reset (`null` se il database non è su file). */
  backupPath: string | null;
  /** Le tabelle dopo il Reset, con il numero di righe. */
  tables: DatabaseTableInfo[];
}

/** Una tabella del database con il numero di righe. */
export interface DatabaseTableInfo {
  table: string;
  rows: number;
}

export interface CsvFile {
  name: string;
  content: string;
}

export interface DatabaseCsvExport {
  files: (CsvFile & { rows: number })[];
}

/** Esito dell'ispezione di una cartella di CSV prima dell'importazione. */
export interface DatabaseCsvInspection {
  tables: { table: string; file: string; rows: number; errors: string[] }[];
  /** File della cartella che non corrispondono a nessuna tabella. */
  ignored: string[];
}

/** Esito di un'importazione di CSV. */
export interface DatabaseImportResult {
  /** Righe copiate per tabella. */
  tables: Record<string, number>;
  total: number;
}

/** Utente senza dati sensibili (mai la password). */
export interface PublicUser {
  id: number;
  username: string;
  fullname: string;
  email: string;
  role: string;
}

export interface AuthState {
  authenticated: boolean;
  user: PublicUser | null;
  /** True se nel database esiste almeno un utente. */
  hasUsers: boolean;
  /** Account senza password utilizzabile (database di versioni precedenti o importati): possono impostarne una. */
  claimable: { id: number; username: string; fullname: string }[];
  /** True se il sistema operativo permette di cifrare la sessione per «Resta connesso». */
  rememberAvailable: boolean;
  /** True se l'utente connesso può usare le funzioni sull'intero database (vedi `permissions.ts`). */
  isAdmin: boolean;
}

export interface RegisterInput {
  username: string;
  fullname: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface LoginInput {
  /** Nome utente o email. */
  identifier: string;
  password: string;
  remember?: boolean;
}

export interface ClaimInput {
  userId: number;
  password: string;
  confirmPassword: string;
  remember?: boolean;
}

export interface ProfileInput {
  username: string;
  fullname: string;
  email: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface BackupInfo {
  name: string;
  size: number;
  /** Data e ora di creazione ('AAAA-MM-GG HH:MM:SS', ora locale), ricavata dal nome del file. */
  createdAt: string;
}

export interface BackupLastRun {
  /** Quando è stato eseguito ('AAAA-MM-GG HH:MM:SS' UTC). */
  at: string;
  ok: boolean;
  /** File creato (se riuscito) oppure descrizione dell'errore. */
  message: string;
  /** Come è partito: all'uscita dall'app oppure su richiesta. */
  trigger: 'quit' | 'manual';
}

export interface BackupSettings {
  folder: string | null;
  enabled: boolean;
  /** Numero massimo di backup conservati. */
  maxBackups: number;
  last: BackupLastRun | null;
  /** Backup presenti nella cartella, dal più recente. */
  backups: BackupInfo[];
}

// ───────────── ETF ─────────────

export type EtfOperationType = 'ACQUISTO' | 'VENDITA';

export interface EtfOperation {
  id: number;
  userID: number;
  data_operazione: string;
  operazione: EtfOperationType;
  broker: string;
  titolo: string;
  isin: string;
  prezzo: number;
  quantita: number;
  sub_totale: number;
  cambio: number | null;
  commissione: number;
  totale: number;
  tags: string | null;
}

/** `current` = quotazione recente; `old` = più vecchia di 7 giorni; `estimated` = nessuna quotazione: si usa il prezzo medio di acquisto. */
export type EtfPriceStatus = 'current' | 'old' | 'estimated';

/** Posizione di un gruppo ISIN + broker + tag (come etf.php). */
export interface EtfPosition {
  key: string;
  isin: string;
  titolo: string;
  broker: string;
  tags: string;
  /** Acquistate − vendute. */
  quantity: number;
  /** Totale degli acquisti − totale delle vendite. */
  invested: number;
  commissions: number;
  /** Prezzo medio di carico: investito / quantità (0 se la quantità non è positiva). */
  avgPrice: number;
  price: number | null;
  priceDate: string | null;
  priceStatus: EtfPriceStatus;
  /** Prezzo usato per il valore: la quotazione, o il prezzo medio se manca. */
  displayPrice: number | null;
  symbol: string | null;
  value: number | null;
  pl: number | null;
  plPct: number | null;
  operations: number;
}

export interface EtfRecap {
  /** ETF distinti con quantità positiva. */
  count: number;
  quantity: number;
  invested: number;
  value: number;
}

export interface EtfInstrument {
  isin: string;
  titolo: string;
  broker: string;
  symbol: string | null;
}

export interface EtfOverview {
  recap: EtfRecap;
  /** Posizioni aperte (quantità > 0), per la tabella aggregata. */
  positions: EtfPosition[];
  /** Tutti i gruppi (anche chiusi), per la vista raggruppata. */
  groups: EtfPosition[];
  operations: EtfOperation[];
  /** Strumenti noti (da tutte le operazioni, senza filtri): per i suggerimenti del form. */
  instruments: EtfInstrument[];
  brokers: string[];
}

export interface EtfOperationInput {
  data_operazione: string;
  operazione: string;
  broker?: string;
  titolo: string;
  isin: string;
  prezzo: number | string;
  quantita: number | string;
  cambio?: number | string | null;
  commissione?: number | string | null;
  tags?: string | null;
}

/** Esito del recupero del prezzo di un ETF (anteprima: nulla è ancora salvato). */
export interface EtfPriceFetchRow {
  isin: string;
  titolo: string;
  symbol: string | null;
  savedPrice: number | null;
  savedDate: string | null;
  price: number | null;
  priceDate: string | null;
  currency: string | null;
  exchange: string | null;
  ok: boolean;
  message: string;
}

export interface EtfPriceSaveInput {
  isin: string;
  symbol?: string | null;
  price?: number | string | null;
  priceDate?: string | null;
  currency?: string | null;
  exchange?: string | null;
}

// ───────────── Suggerimenti di completamento (Spese / Entrate) ─────────────

export interface NameSuggestion {
  /** Nome come scritto nell'ultima voce con quel nome. */
  name: string;
  /** Descrizione dell'ultima voce con quel nome che ne ha una ('' se nessuna). */
  description: string;
  /** Categoria più usata con quel nome (a parità la più recente), se presente. */
  categoryID: number | null;
  /** Quante voci hanno quel nome. */
  count: number;
}

export interface DescriptionSuggestion {
  text: string;
  /** Nome della voce più recente con questa descrizione. */
  name: string;
}

export interface EntrySuggestions {
  names: NameSuggestion[];
  descriptions: DescriptionSuggestion[];
}

// ───────────── Crypto ─────────────

export type CryptoOperationType = 'BUY' | 'SELL';

export interface CryptoOperation {
  id: number;
  userID: number;
  date: string;
  operation: CryptoOperationType;
  /** Exchange o wallet ('' se non indicato). */
  platform: string;
  name: string;
  /** Simbolo della moneta (es. BTC): identifica la crypto, come l'ISIN per gli ETF. */
  symbol: string;
  price: number;
  quantity: number;
  subtotal: number;
  fee: number;
  total: number;
  tags: string | null;
}

/** `current` = quotazione recente; `old` = più vecchia di 7 giorni; `estimated` = nessuna quotazione: si usa il prezzo medio di acquisto. */
export type CryptoPriceStatus = 'current' | 'old' | 'estimated';

/** Posizione di un gruppo simbolo + piattaforma + tag. */
export interface CryptoPosition {
  key: string;
  symbol: string;
  name: string;
  platform: string;
  tags: string;
  /** Acquistate − vendute (fino a 8 decimali). */
  quantity: number;
  /** Totale degli acquisti − totale delle vendite. */
  invested: number;
  fees: number;
  avgPrice: number;
  price: number | null;
  priceDate: string | null;
  priceStatus: CryptoPriceStatus;
  displayPrice: number | null;
  ticker: string | null;
  value: number | null;
  pl: number | null;
  plPct: number | null;
  operations: number;
}

export interface CryptoRecap {
  /** Crypto distinte con quantità positiva. */
  count: number;
  invested: number;
  value: number;
  pl: number;
}

export interface CryptoAsset {
  symbol: string;
  name: string;
  platform: string;
  ticker: string | null;
}

export interface CryptoOverview {
  recap: CryptoRecap;
  positions: CryptoPosition[];
  groups: CryptoPosition[];
  operations: CryptoOperation[];
  /** Crypto note (da tutte le operazioni, senza filtri): per i suggerimenti del form. */
  assets: CryptoAsset[];
  platforms: string[];
}

export interface CryptoOperationInput {
  date: string;
  operation: string;
  platform?: string;
  name: string;
  symbol: string;
  price: number | string;
  quantity: number | string;
  fee?: number | string | null;
  tags?: string | null;
}

/** Esito del recupero del prezzo di una crypto (anteprima: nulla è ancora salvato). */
export interface CryptoPriceFetchRow {
  symbol: string;
  name: string;
  ticker: string | null;
  savedPrice: number | null;
  savedDate: string | null;
  price: number | null;
  priceDate: string | null;
  currency: string | null;
  exchange: string | null;
  ok: boolean;
  message: string;
}

export interface CryptoPriceSaveInput {
  symbol: string;
  ticker?: string | null;
  price?: number | string | null;
  priceDate?: string | null;
  currency?: string | null;
  exchange?: string | null;
}

// ───────────── Risparmi: grafici ─────────────

export interface SavingsSlice {
  label: string;
  value: number;
  /** Percentuale sul totale delle fette (0-100, 2 decimali). */
  percent: number;
}

export interface SavingsCharts {
  /** Importo attuale per nome, dalle voci mostrate (filtro Data e ricerca applicati). */
  byName: SavingsSlice[];
  /** Importo attuale per conto, dalle voci mostrate. */
  byAccount: SavingsSlice[];
  /** Per ogni anno: risparmiato nell'anno e totale con gli anni precedenti (tutte le voci). */
  yearly: { year: number; saved: number; cumulative: number }[];
}

// ───────────── Analisi ─────────────

export interface AnalysisResult {
  columns: string[];
  rows: (string | number | null)[][];
  /** Ci sono altre righe oltre `limit`. */
  truncated: boolean;
  limit: number;
  elapsedMs: number;
}

export interface AnalysisSchemaTable {
  name: string;
  columns: { name: string; type: string }[];
}

export interface SavedQuery {
  id: number;
  name: string;
  sql: string;
  updatedAt: string;
}

// ───────────── Anagrafiche: valute e impostazioni; colonne; grafici Investimenti ─────────────

export interface CurrencyRow {
  code: string;
  name: string;
  symbol: string;
  /** Quante voci (conti, spese, entrate, risparmi, investimenti, trasferimenti) la usano. */
  inUse: number;
}

export interface AppSettingRow {
  key: string;
  value: string | null;
  updatedAt: string | null;
}

/** Colonne nascoste in vigore: la scelta dell'utente (`custom`) o i predefiniti della sezione. */
export interface ColumnPreferencesResult {
  hidden: string[];
  defaults: string[];
  custom: boolean;
}

export interface InvestmentsCharts {
  byName: SavingsSlice[];
  byAccount: SavingsSlice[];
  /** Per ogni anno: investito nell'anno e totale con gli anni precedenti. In futuro il totale potrà includere i guadagni. */
  yearly: { year: number; invested: number; cumulative: number }[];
}
