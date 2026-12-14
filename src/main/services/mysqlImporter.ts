import type { MysqlImportResult } from '../../shared/types';
import type { Database, SqlValue } from '../db/database';
import { IMPORT_TABLES } from '../db/schema';

/** Converte i valori letti dalla sorgente in qualcosa di inseribile in SQLite. */
function toSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace('T', ' ');
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return value;
  return String(value);
}

/**
 * Copia l'intero contenuto di un database sorgente (tipicamente MySQL) nel
 * database di destinazione, conservando gli id originali.
 *
 * Comportamento "sostituisci": i dati esistenti nelle tabelle di destinazione
 * vengono eliminati prima della copia, e tutto avviene in UNA transazione
 * (se qualcosa fallisce il database di destinazione resta com'era).
 * La sorgente è solo letta.
 */
export async function importFromDatabase(source: Database, target: Database): Promise<MysqlImportResult> {
  // Lettura completa dalla sorgente prima di scrivere: i dati sono di dimensioni
  // contenute e così non si tiene aperta la sorgente durante la transazione.
  const data = new Map<string, Record<string, unknown>[]>();
  for (const { table } of IMPORT_TABLES) {
    data.set(table, await source.query(`SELECT * FROM \`${table}\``));
  }

  const counts: Record<string, number> = {};
  await target.transaction(async (tx) => {
    // Svuota in ordine inverso di dipendenza.
    for (const { table } of [...IMPORT_TABLES].reverse()) {
      await tx.execute(`DELETE FROM \`${table}\``);
    }
    // Copia in ordine di dipendenza.
    for (const { table, columns } of IMPORT_TABLES) {
      const rows = data.get(table) ?? [];
      const sql = `INSERT INTO \`${table}\` (${columns.map((c) => `\`${c}\``).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
      for (const row of rows) {
        await tx.execute(sql, columns.map((c) => toSqlValue(row[c])));
      }
      counts[table] = rows.length;
    }
  });

  return { tables: counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}
