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
  accounts: { id: number; name: string; currency: string }[];
  categories: { id: number; name: string; groupID: number; groupName: string; groupType: CategoryType; priority: number }[];
  categoryGroups: { id: number; name: string; type: CategoryType }[];
  payers: { id: number; name: string }[];
  currencies: { code: string; name: string; symbol: string | null }[];
}

export interface AppInfo {
  version: string;
  userId: number;
  username: string;
  dbPath: string;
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
  byCategory: (SummaryLine & { categoryID: number; categoryName: string })[];
  byPriority: { principali: SummaryLine; extra: SummaryLine };
}

export interface IncomeByYearCategory {
  years: number[];
  categories: string[];
  /** matrix[anno][categoria] = totale */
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
  totalInvestment: number;
  totalWealth: number;
  expensePct: number;
  savingPct: number;
  investmentPct: number;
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

export interface MysqlConnectionConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export interface MysqlImportResult {
  /** Righe copiate per tabella. */
  tables: Record<string, number>;
  total: number;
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

export type DatabaseImportResult = MysqlImportResult;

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
