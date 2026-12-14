import type { EntityKey } from './entities';
import type {
  AccountMovement, AccountWithBalance, AppInfo, CsvExportResult, CsvImportResult,
  DashboardData, IncomeByYearCategory, Lookups, MysqlConnectionConfig, MysqlImportResult,
  Period, RecapRow, Row, SummaryData, WealthRow,
} from './types';

/**
 * Contratto dell'API esposta dal processo principale all'interfaccia.
 * Il main lo implementa (controllo a compile-time), la UI lo usa tramite proxy.
 */
export interface ApiContract {
  appInfo(): Promise<AppInfo>;
  getLookups(): Promise<Lookups>;

  listEntities(key: EntityKey, period?: Period): Promise<Row[]>;
  createEntity(key: EntityKey, data: Row): Promise<Row>;
  updateEntity(key: EntityKey, id: number, data: Row): Promise<Row>;
  deleteEntity(key: EntityKey, id: number): Promise<void>;

  getDashboard(period: Period): Promise<DashboardData>;
  getAccountsWithBalance(): Promise<AccountWithBalance[]>;
  getAccountMovements(accountId: number): Promise<AccountMovement[]>;
  getSummary(kind: 'expense' | 'income', period: Period): Promise<SummaryData>;
  getIncomeByYearCategory(): Promise<IncomeByYearCategory>;
  getRecap(): Promise<RecapRow[]>;

  listWealth(): Promise<WealthRow[]>;
  saveWealthSnapshot(year: number, amount: number): Promise<WealthRow>;
  updateWealth(year: number, data: Partial<Omit<WealthRow, 'userID' | 'year'>>): Promise<WealthRow>;
  deleteWealth(year: number): Promise<void>;

  exportExpensesCsv(): Promise<CsvExportResult>;
  /** Esporta Entrate, Risparmi, Investimenti, Conti o Trasferimenti (con nomi leggibili). */
  exportEntityCsv(key: EntityKey, period?: Period): Promise<CsvExportResult>;
  importExpensesCsv(text: string): Promise<CsvImportResult>;
  importFromMysql(config: MysqlConnectionConfig): Promise<MysqlImportResult>;
}

export type ApiMethod = keyof ApiContract;

/** Codici di errore di dominio, propagati fino all'interfaccia. */
export type ApiErrorCode = 'VALIDATION' | 'NOT_FOUND' | 'IN_USE' | 'IMPORT' | 'INTERNAL';
