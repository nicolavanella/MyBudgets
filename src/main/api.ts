import { isEntityKey } from '../shared/entities';
import type { ApiContract, AuthApiContract } from '../shared/api';
import type { AppInfo, Period } from '../shared/types';
import type { Database } from './db/database';
import { validationError } from './errors';
import { CrudRepository } from './repositories/crudRepository';
import { LookupRepository } from './repositories/lookupRepository';
import { ReportRepository } from './repositories/reportRepository';
import { filterEntityRows, parseSearchTerms } from './repositories/search';
import { WealthRepository } from './repositories/wealthRepository';
import { importExpensesCsv } from './services/csvService';
import { exportDatabaseCsv, importDatabaseCsv, inspectDatabaseCsv, listDatabaseTables } from './services/dbCsv';
import { exportEntityCsv } from './services/entityCsvExport';
import { CryptoService } from './crypto/service';
import { EtfService } from './etf/service';
import { AnalysisService } from './services/analysis';
import { DatabaseAdmin } from './services/databaseAdmin';
import { ColumnPreferences } from './services/columnPreferences';
import { buildInvestmentsCharts, buildSavingsCharts } from './services/savingsCharts';
import { AppSettingsService, CurrencyService } from './services/registryTables';
import { getEntrySuggestions } from './services/suggestions';
import type { AuthService } from './auth/authService';
import { assertAdmin } from './auth/permissions';
import type { BackupService } from './services/backup';
import { ensureUserExists, type UserContext } from './userContext';

export interface ApiDependencies {
  db: Database;
  userContext: UserContext;
  appVersion: string;
  dbPath: string;
  now?: () => Date;
  /**
   * Chiamata dopo un'importazione che può aver sostituito gli utenti. Di default ricrea
   * l'utente corrente se manca (le chiavi esterne lo richiedono); l'app, con il login,
   * la sostituisce con la verifica della sessione.
   */
  afterImport?: () => Promise<void>;
  /** Cartella dei dati di default da ricaricare dopo il Reset del database (assente = non si ricaricano). */
  defaultsDir?: string;
  /** Servizio di backup (assente nei test che non ne hanno bisogno). */
  backup?: BackupService;
  /** Sostituibile nei test per i prezzi ETF (per default il `fetch` di Node/Electron). */
  fetchFn?: typeof fetch;
}

/** Metodi che riguardano l'intero database: riservati agli amministratori (vedi `auth/permissions.ts`). */
export const ADMIN_ONLY_METHODS = [
  'listDatabaseTables', 'getDatabaseOverview', 'resetDatabase', 'exportDatabaseCsv', 'inspectDatabaseCsv', 'importDatabaseCsv',
  'getBackupSettings', 'saveBackupSettings', 'runBackupNow',
  'listAppSettings', 'updateAppSetting', 'deleteAppSetting',
] as const;
const ADMIN_ONLY = new Set<string>(ADMIN_ONLY_METHODS);

function assertPeriod(period: Period | undefined): Period {
  if (!period || !['month', 'year', 'all'].includes(period.filter)) {
    throw validationError('Periodo non valido');
  }
  return period;
}

function assertEntity(key: unknown) {
  if (!isEntityKey(key)) throw validationError(`Entità sconosciuta: ${String(key)}`);
  return key;
}

/**
 * Implementazione dell'API usata dall'interfaccia (via IPC).
 *
 * Qui NON c'è dipendenza da Electron: è solo logica applicativa, quindi
 * testabile direttamente. L'utente corrente viene letto a ogni chiamata dal
 * `UserContext`, così un futuro login non richiede modifiche a questo file.
 */
export function createApi(deps: ApiDependencies): ApiContract {
  const afterImport = deps.afterImport ?? (() => ensureUserExists(deps.db, deps.userContext.getCurrentUserId()));
  const { db, userContext } = deps;
  const now = deps.now ?? (() => new Date());
  const uid = () => userContext.getCurrentUserId();

  const crud = new CrudRepository(db);
  const reports = new ReportRepository(db);
  const wealth = new WealthRepository(db);
  const lookups = new LookupRepository(db);
  const etf = new EtfService(db, { now, fetchFn: deps.fetchFn });
  const columnPrefs = new ColumnPreferences(db);
  const analysis = new AnalysisService(db, now);
  const currencies = new CurrencyService(db, now);
  const appSettings = new AppSettingsService(db, now);
  const databaseAdmin = new DatabaseAdmin(db, { dbPath: deps.dbPath, defaultsDir: deps.defaultsDir, now });
  const crypto = new CryptoService(db, { now, fetchFn: deps.fetchFn });
  const needBackup = () => {
    if (!deps.backup) throw validationError('Backup non disponibile');
    return deps.backup;
  };

  const api: ApiContract = {
    async appInfo(): Promise<AppInfo> {
      const user = await db.queryOne<{ username: string }>('SELECT `username` FROM `user` WHERE `id` = ?', [uid()]);
      const sqlite = await db.queryOne<{ v: string }>('SELECT sqlite_version() AS v');
      const versions = process.versions as Record<string, string | undefined>; // `electron` e `chrome` esistono solo dentro Electron
      return {
        version: deps.appVersion, userId: uid(), username: user?.username ?? '?', dbPath: deps.dbPath,
        runtime: { electron: versions.electron ?? '—', chrome: versions.chrome ?? '—', node: versions.node ?? '—', sqlite: sqlite?.v ?? '—' },
      };
    },
    getLookups: () => lookups.getAll(uid()),

    listEntities: async (key, period, search) => {
      const entity = assertEntity(key);
      const rows = await crud.list(entity, uid(), period ? assertPeriod(period) : undefined);
      const terms = parseSearchTerms(search);
      return terms.length > 0 ? filterEntityRows(entity, rows, await lookups.getAll(uid()), terms) : rows;
    },
    createEntity: async (key, data) => crud.create(assertEntity(key), uid(), data),
    updateEntity: async (key, id, data) => crud.update(assertEntity(key), uid(), Number(id), data),
    deleteEntity: async (key, id) => crud.delete(assertEntity(key), uid(), Number(id)),

    getEntrySuggestions: async (kind) => {
      if (kind !== 'expense' && kind !== 'income') throw validationError('Tipo di voce non valido');
      return getEntrySuggestions(db, uid(), kind);
    },

    getSavingsCharts: async (period, search) => {
      const all = await crud.list('saving', uid());
      const terms = parseSearchTerms(search);
      const l = await lookups.getAll(uid());
      let shown = period ? await crud.list('saving', uid(), assertPeriod(period)) : all;
      if (terms.length > 0) shown = filterEntityRows('saving', shown, l, terms);
      return buildSavingsCharts(shown, all, new Map(l.accounts.map((a) => [a.id, a.name])));
    },

    getInvestmentsCharts: async (period, search) => {
      const all = await crud.list('investment', uid());
      const terms = parseSearchTerms(search);
      const l = await lookups.getAll(uid());
      let shown = period ? await crud.list('investment', uid(), assertPeriod(period)) : all;
      if (terms.length > 0) shown = filterEntityRows('investment', shown, l, terms);
      return buildInvestmentsCharts(shown, all, new Map(l.accounts.map((a) => [a.id, a.name])));
    },

    listCurrencies: async () => currencies.list(),
    createCurrency: async (input) => currencies.create(input),
    updateCurrency: async (code, input) => currencies.update(String(code), input),
    deleteCurrency: async (code) => currencies.delete(String(code)),
    listAppSettings: async () => appSettings.list(),
    updateAppSetting: async (key, value) => appSettings.update(String(key), value),
    deleteAppSetting: async (key) => appSettings.delete(String(key)),

    runAnalysisQuery: async (sql) => analysis.run(sql),
    exportAnalysisCsv: async (sql) => analysis.exportCsv(sql),
    getAnalysisSchema: async () => analysis.schema(),
    listSavedQueries: async () => analysis.listSaved(uid()),
    saveQuery: async (name, sql) => analysis.save(uid(), name, sql),
    deleteSavedQuery: async (id) => analysis.deleteSaved(uid(), Number(id)),

    getColumnPreferences: async (section) => columnPrefs.getEffective(uid(), section),
    saveColumnPreferences: async (section, hidden) => columnPrefs.save(uid(), section, hidden),

    getFirstEntryYear: async () => reports.getFirstEntryYear(uid()),

    getDatabaseOverview: async () => databaseAdmin.listTables(),
    async resetDatabase(confirmation) {
      const result = await databaseAdmin.reset(confirmation);
      await afterImport(); // la sessione dell'utente connesso non esiste più: si riverifica
      return result;
    },

    getDashboard: async (period) => reports.getDashboard(uid(), assertPeriod(period)),
    getAccountsWithBalance: async (search) => {
      const rows = await reports.getAccountsWithBalance(uid());
      const terms = parseSearchTerms(search);
      return terms.length > 0 ? (filterEntityRows('account', rows as never, await lookups.getAll(uid()), terms) as unknown as typeof rows) : rows;
    },
    getAccountMovements: (accountId) => reports.getAccountMovements(uid(), Number(accountId)),
    getSummary: async (kind, period, search) => {
      if (kind !== 'expense' && kind !== 'income') throw validationError('Tipo di riepilogo non valido');
      return reports.getSummary(uid(), kind, assertPeriod(period), now(), search);
    },
    getIncomeByYearCategory: (search) => reports.getIncomeByYearCategory(uid(), search),
    getRecap: async () => reports.getRecap(uid(), await crypto.recapByYear(uid())),

    listWealth: () => wealth.list(uid()),
    saveWealthSnapshot: async (year, amount) => wealth.saveSnapshot(uid(), Number(year), Number(amount)),
    updateWealth: (year, data) => wealth.update(uid(), Number(year), data),
    deleteWealth: (year) => wealth.delete(uid(), Number(year)),

    exportEntityCsv: async (key, period, search) =>
      exportEntityCsv(db, uid(), assertEntity(key), period ? assertPeriod(period) : undefined, now(), search),
    importExpensesCsv: (text) => importExpensesCsv(db, uid(), String(text)),

    getEtfOverview: async (period, search) => etf.overview(uid(), period ? assertPeriod(period) : undefined, search),
    createEtfOperation: async (input) => etf.create(uid(), input),
    updateEtfOperation: async (id, input) => etf.update(uid(), Number(id), input),
    deleteEtfOperation: async (id) => etf.delete(uid(), Number(id)),
    fetchEtfPrices: async (symbols) => etf.fetchPrices(uid(), symbols),
    saveEtfPrices: async (rows) => etf.savePrices(uid(), rows),
    exportEtfCsv: async (view, period, search) => etf.exportCsv(uid(), view, period ? assertPeriod(period) : undefined, search),

    getCryptoOverview: async (period, search) => crypto.overview(uid(), period ? assertPeriod(period) : undefined, search),
    createCryptoOperation: async (input) => crypto.create(uid(), input),
    updateCryptoOperation: async (id, input) => crypto.update(uid(), Number(id), input),
    deleteCryptoOperation: async (id) => crypto.delete(uid(), Number(id)),
    fetchCryptoPrices: async (tickers) => crypto.fetchPrices(uid(), tickers),
    saveCryptoPrices: async (rows) => crypto.savePrices(uid(), rows),
    exportCryptoCsv: async (view, period, search) => crypto.exportCsv(uid(), view, period ? assertPeriod(period) : undefined, search),

    listDatabaseTables: () => listDatabaseTables(db),
    exportDatabaseCsv: (tables) => exportDatabaseCsv(db, tables),
    inspectDatabaseCsv: async (files) => inspectDatabaseCsv(files),
    async importDatabaseCsv(files, tables) {
      const result = await importDatabaseCsv(db, files, tables, { defaultUserId: uid() });
      await afterImport();
      return result;
    },

    getBackupSettings: async () => needBackup().getSettings(),
    saveBackupSettings: async (input) => needBackup().saveSettings(input),
    runBackupNow: async () => needBackup().runBackup('manual'),
  };

  // Guardia: OGNI metodo dei dati richiede un utente connesso, anche quelli che
  // non leggono l'utente (es. l'elenco delle tabelle del database).
  return Object.fromEntries(
    Object.entries(api).map(([name, fn]) => [
      name,
      async (...args: unknown[]) => {
        const userId = uid();
        if (ADMIN_ONLY.has(name)) await assertAdmin(db, userId);
        return (fn as (...a: unknown[]) => Promise<unknown>)(...args);
      },
    ]),
  ) as unknown as ApiContract;
}

/** Accesso e registrazione: gli unici metodi chiamabili senza essere connessi. */
export function createAuthApi(auth: AuthService): AuthApiContract {
  return {
    getAuthState: () => auth.getState(),
    register: (input) => auth.register(input),
    login: (input) => auth.login(input),
    claimAccount: (input) => auth.claimAccount(input),
    logout: () => auth.logout(),
    updateProfile: (input) => auth.updateProfile(input),
    changePassword: (input) => auth.changePassword(input),
  };
}
