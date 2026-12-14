/** Tipi condivisi tra processo principale e interfaccia. */

export type Row = Record<string, unknown>;

export type PeriodFilter = 'month' | 'year' | 'all';

/** Periodo di analisi: mese+anno, solo anno oppure tutto. */
export interface Period {
  filter: PeriodFilter;
  month: number; // 1-12
  year: number;
}

export interface Lookups {
  accounts: { id: number; name: string; currency: string }[];
  categories: { id: number; name: string; groupID: number; groupName: string; priority: number }[];
  categoryGroups: { id: number; name: string }[];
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
