import { ENTITIES, type EntityKey } from '../../shared/entities';
import type { CsvExportResult, Period, Row } from '../../shared/types';
import type { Database } from '../db/database';
import { validationError } from '../errors';
import { CrudRepository } from '../repositories/crudRepository';
import { LookupRepository } from '../repositories/lookupRepository';
import { ReportRepository } from '../repositories/reportRepository';
import { filterEntityRows, parseSearchTerms } from '../repositories/search';
import { stringifyCsv } from './csv';

/** Entità esportabili e prefisso del nome file. */
const EXPORTABLE: Partial<Record<EntityKey, string>> = {
  expense: 'spese',
  income: 'entrate',
  saving: 'risparmi',
  investment: 'investimenti',
  account: 'conti',
  accounttransfer: 'trasferimenti',
};

export const EXPORTABLE_ENTITIES = Object.keys(EXPORTABLE) as EntityKey[];

/**
 * Esporta in CSV una delle entità elencate in `EXPORTABLE`.
 *
 * Formato: prima colonna `id`, poi tutti i campi dell'entità; accanto a ogni
 * riferimento (conto, categoria, pagatore) c'è una colonna con il NOME
 * leggibile (es. `categoryID` + `categoryName`). Gli id restano nel file così
 * un futuro import potrà ricollegare i dati. Per i conti si aggiunge il saldo
 * attuale. Il periodo, se indicato, filtra per la data dell'entità (per conti
 * e anagrafiche senza data viene ignorato).
 */
export async function exportEntityCsv(
  db: Database,
  userId: number,
  key: EntityKey,
  period?: Period,
  now: Date = new Date(),
  search?: string,
): Promise<CsvExportResult> {
  const prefix = EXPORTABLE[key];
  if (!prefix) throw validationError(`Esportazione CSV non disponibile per «${ENTITIES[key]?.labelPlural ?? key}»`);
  const meta = ENTITIES[key];

  let rows: Row[] =
    key === 'account'
      ? await new ReportRepository(db).getAccountsWithBalance(userId)
      : await new CrudRepository(db).list(key, userId, period);

  const lookups = await new LookupRepository(db).getAll(userId);
  // Il file contiene ciò che si vede in tabella: con una ricerca attiva, solo le righe trovate.
  rows = filterEntityRows(key, rows, lookups, parseSearchTerms(search));
  const nameOf = (lookup: string | undefined, value: unknown): string => {
    const id = Number(value);
    switch (lookup) {
      case 'account': return lookups.accounts.find((a) => a.id === id)?.name ?? '';
      case 'category': return lookups.categories.find((c) => c.id === id)?.name ?? '';
      case 'payer': return lookups.payers.find((p) => p.id === id)?.name ?? '';
      default: return '';
    }
  };
  const hasName = (lookup: string | undefined) => lookup === 'account' || lookup === 'category' || lookup === 'payer';

  const header: string[] = ['id'];
  for (const f of meta.fields) {
    header.push(f.name);
    if (f.type === 'select' && hasName(f.lookup)) header.push(f.name.replace(/ID$/, 'Name'));
  }
  if (key === 'account') header.push('currentAmount');

  const body = rows.map((row) => {
    const line: unknown[] = [row.id];
    for (const f of meta.fields) {
      line.push(row[f.name]);
      if (f.type === 'select' && hasName(f.lookup)) line.push(nameOf(f.lookup, row[f.name]));
    }
    if (key === 'account') line.push(row.currentAmount);
    return line;
  });

  return {
    csv: stringifyCsv([header, ...body]),
    count: rows.length,
    suggestedName: `${prefix}-${now.toISOString().slice(0, 10)}.csv`,
  };
}
