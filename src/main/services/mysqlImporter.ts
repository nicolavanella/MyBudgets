import type { MysqlImportResult } from '../../shared/types';
import type { Database } from '../db/database';
import { IMPORT_TABLES } from '../db/schema';
import { replaceTables, type ReplaceOptions, type RowData } from './tableReplace';

/**
 * Copia l'intero contenuto di un database sorgente (tipicamente MySQL) nel
 * database di destinazione, conservando gli id originali.
 *
 * Comportamento "sostituisci": i dati esistenti nelle tabelle di destinazione
 * vengono eliminati prima della copia, e tutto avviene in UNA transazione
 * (se qualcosa fallisce il database di destinazione resta com'era).
 * La sorgente è solo letta. Le colonne che la sorgente non ha (es. il tipo dei
 * gruppi di categorie) vengono dedotte durante l'inserimento.
 */
export async function importFromDatabase(source: Database, target: Database, options: ReplaceOptions = {}): Promise<MysqlImportResult> {
  // Lettura completa dalla sorgente prima di scrivere: i dati sono di dimensioni
  // contenute e così non si tiene aperta la sorgente durante la transazione.
  const plan = new Map<string, RowData[]>();
  for (const { table } of IMPORT_TABLES) {
    plan.set(table, await source.query(`SELECT * FROM \`${table}\``));
  }
  const tables = await target.transaction((tx) => replaceTables(tx, plan, options));
  return { tables, total: Object.values(tables).reduce((a, b) => a + b, 0) };
}
