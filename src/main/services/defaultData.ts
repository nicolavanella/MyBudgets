import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IMPORT_TABLES } from '../db/schema';
import { nowSql, type Database } from '../db/database';
import { parseTableCsv } from './dbCsv';
import { insertRows, toSqlValue, type RowData } from './tableReplace';

/** Chiave in `app_settings`: i dati di default si caricano UNA sola volta. */
export const DEFAULT_DATA_MARKER = 'defaultData.applied';

export interface DefaultDataResult {
  /** False se i default erano già stati caricati in precedenza. */
  applied: boolean;
  groups: number;
  categories: number;
  /** Valute inserite o aggiornate. */
  currencies: number;
}

const spec = (table: string) => IMPORT_TABLES.find((t) => t.table === table)!;

function readDefaults(dir: string, table: string): RowData[] {
  const file = join(dir, `${table}.csv`);
  const { rows, errors } = parseTableCsv(spec(table), readFileSync(file, 'utf8'));
  if (errors.length > 0) throw new Error(`File di default non valido (${file}): ${errors[0]}`);
  return rows;
}

/**
 * Carica i dati di default (valute, gruppi di categorie e categorie) dai file
 * CSV inclusi nell'app (`resources/defaults`), UNA sola volta per database.
 *
 * Regole (mai toccare dati dell'utente):
 *  - gruppi e categorie si inseriscono, con gli id del file, solo se ENTRAMBE le
 *    tabelle sono vuote (formano un insieme: le categorie dipendono dai gruppi);
 *  - le valute mancanti si inseriscono; quelle già presenti ma «non modificate»
 *    (senza tasso né data del tasso: sono i valori seminati dalla migrazione 2)
 *    vengono completate con i dati del file; quelle con un tasso restano intatte;
 *  - fatto questo si registra un marcatore: se l'utente cancella dei dati i default NON tornano.
 * Il tipo dei gruppi (Entrata, Spesa…) viene dedotto dal nome, come per ogni importazione.
 */
export async function applyDefaultData(db: Database, dir: string): Promise<DefaultDataResult> {
  const done = await db.queryOne('SELECT 1 AS ok FROM `app_settings` WHERE `key` = ?', [DEFAULT_DATA_MARKER]);
  if (done) return { applied: false, groups: 0, categories: 0, currencies: 0 };

  // Si legge e valida tutto PRIMA di scrivere: un file rotto non lascia dati a metà.
  const groups = readDefaults(dir, 'categorygroup');
  const categories = readDefaults(dir, 'category');
  const currencies = readDefaults(dir, 'currency');

  const result: DefaultDataResult = { applied: true, groups: 0, categories: 0, currencies: 0 };
  await db.transaction(async (tx) => {
    const count = async (table: string) =>
      Number((await tx.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM \`${table}\``))?.n ?? 0);

    if ((await count('categorygroup')) === 0 && (await count('category')) === 0) {
      await insertRows(tx, spec('categorygroup'), groups);
      await insertRows(tx, spec('category'), categories);
      result.groups = groups.length;
      result.categories = categories.length;
    }

    for (const row of currencies) {
      const existing = await tx.queryOne('SELECT `code` FROM `currency` WHERE `code` = ?', [String(row.code)]);
      if (!existing) {
        await insertRows(tx, spec('currency'), [row]);
        result.currencies++;
      } else {
        const res = await tx.execute(
          'UPDATE `currency` SET `name` = ?, `symbol` = ?, `exchangeRateToBase` = ?, `exchangeRateDate` = ?, `createdAt` = ?, `modifiedAt` = ? ' +
            'WHERE `code` = ? AND `exchangeRateToBase` IS NULL AND `exchangeRateDate` IS NULL',
          [row.name, row.symbol, row.exchangeRateToBase, row.exchangeRateDate, row.createdAt, row.modifiedAt, row.code].map(toSqlValue),
        );
        result.currencies += res.changes;
      }
    }

    await tx.execute('INSERT INTO `app_settings` (`key`, `value`, `updatedAt`) VALUES (?,?,?)', [
      DEFAULT_DATA_MARKER, nowSql(), nowSql(),
    ]);
  });
  return result;
}
