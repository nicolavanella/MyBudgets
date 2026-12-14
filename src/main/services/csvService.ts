import type { CsvExportResult, CsvImportResult, Row } from '../../shared/types';
import type { Database } from '../db/database';
import { DomainError } from '../errors';
import { CrudRepository } from '../repositories/crudRepository';
import { parseCsv, stringifyCsv } from './csv';

/** Colonne esportate, identiche a quelle dell'app PHP. */
export const EXPENSE_CSV_COLUMNS = [
  'Id', 'userID', 'categoryID', 'accountID', 'name', 'description', 'date', 'amount', 'currency', 'tags',
] as const;

const REQUIRED_COLUMNS = ['categoryID', 'accountID', 'name', 'date', 'amount', 'currency'];

/** Esporta le spese dell'utente in CSV (il BOM per Excel lo aggiunge chi scrive il file). */
export async function exportExpensesCsv(db: Database, userId: number, now: Date = new Date()): Promise<CsvExportResult> {
  const rows = await db.query(
    'SELECT `id`, `userID`, `categoryID`, `accountID`, `name`, `description`, `date`, `amount`, `currency`, `tags` FROM `expense` WHERE `userID` = ? ORDER BY `id`',
    [userId],
  );
  const body = rows.map((r) => [r.id, r.userID, r.categoryID, r.accountID, r.name, r.description, r.date, r.amount, r.currency, r.tags]);
  const stamp = now.toISOString().slice(0, 10);
  return {
    csv: stringifyCsv([[...EXPENSE_CSV_COLUMNS], ...body]),
    count: rows.length,
    suggestedName: `spese-${stamp}.csv`,
  };
}

/** Sentinella per annullare la transazione quando ci sono righe non valide. */
class RollbackSignal extends Error {}

/**
 * Importa spese da CSV.
 *
 * Differenze volute rispetto all'app PHP:
 *  - le colonne sono riconosciute per NOME (non per posizione);
 *  - `Id` e `userID` del file vengono ignorati: le spese appartengono SEMPRE
 *    all'utente corrente (il PHP usava la prima colonna come userID);
 *  - ogni riga è validata come un inserimento manuale;
 *  - tutto o niente: se anche una sola riga è errata non viene importato nulla
 *    e si restituiscono gli errori con il numero di riga.
 */
export async function importExpensesCsv(db: Database, userId: number, text: string): Promise<CsvImportResult> {
  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (err) {
    throw new DomainError('IMPORT', (err as Error).message);
  }
  if (table.length === 0) throw new DomainError('IMPORT', 'Il file CSV è vuoto');

  const header = table[0].map((h) => h.trim());
  const index = new Map(header.map((h, i) => [h.toLowerCase(), i]));
  const missing = REQUIRED_COLUMNS.filter((c) => !index.has(c.toLowerCase()));
  if (missing.length > 0) {
    throw new DomainError('IMPORT', `Colonne mancanti nel CSV: ${missing.join(', ')}`);
  }
  const cell = (row: string[], name: string) => {
    const i = index.get(name.toLowerCase());
    return i === undefined ? undefined : (row[i] ?? '').trim();
  };

  const errors: CsvImportResult['errors'] = [];
  let imported = 0;

  try {
    await db.transaction(async (tx) => {
      const crud = new CrudRepository(tx);
      for (let r = 1; r < table.length; r++) {
        const line = r + 1; // riga del file (l'intestazione è la 1)
        const row = table[r];
        const data: Row = {
          categoryID: cell(row, 'categoryID'),
          accountID: cell(row, 'accountID'),
          name: cell(row, 'name'),
          description: cell(row, 'description'),
          date: cell(row, 'date'),
          amount: cell(row, 'amount'),
          currency: cell(row, 'currency'),
          tags: cell(row, 'tags'),
        };
        try {
          await crud.create('expense', userId, data);
          imported++;
        } catch (err) {
          if (err instanceof DomainError) errors.push({ line, message: err.message });
          else throw err;
        }
      }
      if (errors.length > 0) throw new RollbackSignal();
    });
  } catch (err) {
    if (err instanceof RollbackSignal) return { imported: 0, errors };
    throw err;
  }
  return { imported, errors };
}
