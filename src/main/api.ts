import { isEntityKey } from '../shared/entities';
import type { ApiContract } from '../shared/api';
import type { AppInfo, MysqlConnectionConfig, Period } from '../shared/types';
import type { Database } from './db/database';
import { MysqlDatabase } from './db/mysqlDatabase';
import { DomainError, validationError } from './errors';
import { CrudRepository } from './repositories/crudRepository';
import { LookupRepository } from './repositories/lookupRepository';
import { ReportRepository } from './repositories/reportRepository';
import { WealthRepository } from './repositories/wealthRepository';
import { importExpensesCsv } from './services/csvService';
import { exportDatabaseCsv, importDatabaseCsv, inspectDatabaseCsv, listDatabaseTables } from './services/dbCsv';
import { exportEntityCsv } from './services/entityCsvExport';
import { importFromDatabase } from './services/mysqlImporter';
import { ensureUserExists, type UserContext } from './userContext';

export interface ApiDependencies {
  db: Database;
  userContext: UserContext;
  appVersion: string;
  dbPath: string;
  /** Iniettabile nei test per sostituire la connessione MySQL. */
  connectSource?: (config: MysqlConnectionConfig) => Promise<Database>;
  now?: () => Date;
}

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
  const { db, userContext } = deps;
  const now = deps.now ?? (() => new Date());
  const uid = () => userContext.getCurrentUserId();

  const crud = new CrudRepository(db);
  const reports = new ReportRepository(db);
  const wealth = new WealthRepository(db);
  const lookups = new LookupRepository(db);

  return {
    async appInfo(): Promise<AppInfo> {
      const user = await db.queryOne<{ username: string }>('SELECT `username` FROM `user` WHERE `id` = ?', [uid()]);
      return { version: deps.appVersion, userId: uid(), username: user?.username ?? '?', dbPath: deps.dbPath };
    },
    getLookups: () => lookups.getAll(uid()),

    listEntities: async (key, period) => crud.list(assertEntity(key), uid(), period ? assertPeriod(period) : undefined),
    createEntity: async (key, data) => crud.create(assertEntity(key), uid(), data),
    updateEntity: async (key, id, data) => crud.update(assertEntity(key), uid(), Number(id), data),
    deleteEntity: async (key, id) => crud.delete(assertEntity(key), uid(), Number(id)),

    getDashboard: async (period) => reports.getDashboard(uid(), assertPeriod(period)),
    getAccountsWithBalance: () => reports.getAccountsWithBalance(uid()),
    getAccountMovements: (accountId) => reports.getAccountMovements(uid(), Number(accountId)),
    getSummary: async (kind, period) => {
      if (kind !== 'expense' && kind !== 'income') throw validationError('Tipo di riepilogo non valido');
      return reports.getSummary(uid(), kind, assertPeriod(period), now());
    },
    getIncomeByYearCategory: () => reports.getIncomeByYearCategory(uid()),
    getRecap: () => reports.getRecap(uid()),

    listWealth: () => wealth.list(uid()),
    saveWealthSnapshot: async (year, amount) => wealth.saveSnapshot(uid(), Number(year), Number(amount)),
    updateWealth: (year, data) => wealth.update(uid(), Number(year), data),
    deleteWealth: (year) => wealth.delete(uid(), Number(year)),

    exportEntityCsv: async (key, period) =>
      exportEntityCsv(db, uid(), assertEntity(key), period ? assertPeriod(period) : undefined, now()),
    importExpensesCsv: (text) => importExpensesCsv(db, uid(), String(text)),

    listDatabaseTables: () => listDatabaseTables(db),
    exportDatabaseCsv: (tables) => exportDatabaseCsv(db, tables),
    inspectDatabaseCsv: async (files) => inspectDatabaseCsv(files),
    async importDatabaseCsv(files, tables) {
      const result = await importDatabaseCsv(db, files, tables);
      // Se la sostituzione di `user` ha tolto l'utente corrente lo ricreiamo (le chiavi esterne lo richiedono).
      await ensureUserExists(db, uid());
      return result;
    },

    async importFromMysql(config) {
      const connect = deps.connectSource ?? ((c) => MysqlDatabase.connect(c));
      let source: Database;
      try {
        source = await connect(config);
      } catch (err) {
        throw new DomainError('IMPORT', `Connessione a MySQL non riuscita: ${(err as Error).message}`);
      }
      try {
        const result = await importFromDatabase(source, db);
        // Se i dati importati non contengono l'utente corrente, lo ricreiamo
        // (le chiavi esterne richiedono che esista).
        await ensureUserExists(db, uid());
        return result;
      } catch (err) {
        if (err instanceof DomainError) throw err;
        throw new DomainError('IMPORT', `Importazione non riuscita: ${(err as Error).message}`);
      } finally {
        await source.close();
      }
    },
  };
}
