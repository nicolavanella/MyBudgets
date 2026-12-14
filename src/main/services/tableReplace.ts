import { inferGroupType } from '../../shared/categoryTypes';
import { CASCADE_DEPENDENTS, IMPORT_TABLES, type ImportTable } from '../db/schema';
import { isForeignKeyError, type Database, type SqlValue } from '../db/database';
import { DomainError } from '../errors';

export type RowData = Record<string, unknown>;

/** Converte i valori letti da una sorgente in qualcosa di inseribile in SQLite. */
export function toSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace('T', ' ');
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return value;
  return String(value);
}

/**
 * Completa una riga prima dell'inserimento: i gruppi di categorie provenienti
 * da sorgenti senza il campo `type` (MySQL, vecchi CSV) vengono classificati
 * per nome/id.
 */
export function prepareRow(table: string, row: RowData): RowData {
  if (table === 'categorygroup' && (row.type === undefined || row.type === null || row.type === '')) {
    return { ...row, type: inferGroupType(Number(row.id), String(row.name ?? '')) };
  }
  if (table === 'account') {
    // Colonne aggiunte dopo (conto predefinito): sorgenti e CSV precedenti non le hanno → nessun predefinito.
    const flag = (v: unknown) => (Number(v) === 1 ? 1 : 0);
    const use = (v: unknown) => (v === undefined || v === null || v === '' ? 1 : flag(v));
    return {
      ...row,
      isDefaultIncome: flag(row.isDefaultIncome), isDefaultExpense: flag(row.isDefaultExpense),
      isDefaultSaving: flag(row.isDefaultSaving), isDefaultInvestment: flag(row.isDefaultInvestment),
      // Tipologie (0.10.0): in sorgenti precedenti mancano → il conto resta utilizzabile per tutte.
      useForIncome: use(row.useForIncome), useForExpense: use(row.useForExpense),
      useForSaving: use(row.useForSaving), useForInvestment: use(row.useForInvestment),
    };
  }
  return row;
}

/** Messaggio comprensibile per un errore di inserimento SQLite. */
export function describeSqlError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/foreign key/i.test(msg)) return 'riferimento a un dato inesistente (chiave esterna)';
  const notNull = /NOT NULL constraint failed: (\S+)/i.exec(msg);
  if (notNull) return `campo obbligatorio vuoto (${notNull[1]})`;
  if (/UNIQUE constraint failed/i.test(msg)) return `valore duplicato (${msg.replace(/^.*failed:\s*/i, '')})`;
  if (/CHECK constraint failed/i.test(msg)) return 'valore non ammesso per la colonna';
  return msg;
}

/** Tabelle (anche indirette) che verrebbero svuotate a cascata eliminando `table`. */
function cascadeClosure(table: string, seen = new Set<string>()): Set<string> {
  for (const child of CASCADE_DEPENDENTS[table] ?? []) {
    if (!seen.has(child)) {
      seen.add(child);
      cascadeClosure(child, seen);
    }
  }
  return seen;
}

/** Impedisce di sostituire una tabella lasciando fuori quelle che verrebbero cancellate a cascata. */
export function assertCascadeSafe(tables: string[]): void {
  const selected = new Set(tables);
  for (const table of tables) {
    const missing = [...cascadeClosure(table)].filter((t) => !selected.has(t));
    if (missing.length > 0) {
      throw new DomainError(
        'IMPORT',
        `Sostituire «${table}» eliminerebbe anche i dati di: ${missing.join(', ')}. Seleziona anche queste tabelle (o importa tutto).`,
      );
    }
  }
}

export interface ReplaceOptions {
  /** Utente che sta importando: proprietario delle operazioni ETF provenienti da sorgenti senza `userID` (MySQL, vecchi CSV). */
  defaultUserId?: number;
}

/**
 * Sceglie a chi assegnare le operazioni ETF senza proprietario: l'utente che importa se esiste tra gli utenti
 * (quelli importati, se si sostituisce anche `user`, altrimenti quelli già presenti), poi l'utente 3
 * (come nell'app PHP), poi il primo utente.
 */
export function pickEtfOwner(userIds: number[], preferred?: number): number | null {
  if (preferred !== undefined && userIds.includes(preferred)) return preferred;
  if (userIds.includes(3)) return 3;
  return userIds.length > 0 ? Math.min(...userIds) : null;
}

/**
 * Sostituisce il contenuto delle tabelle in `plan` (nome tabella -> righe).
 * Va chiamata DENTRO una transazione: se solleva un errore la transazione
 * viene annullata e il database resta com'era.
 * Cancella in ordine inverso di dipendenza e inserisce in ordine di dipendenza,
 * così le chiavi esterne restano valide. Gli id delle righe sono conservati.
 */
export async function replaceTables(
  tx: Database,
  plan: Map<string, RowData[]>,
  options: ReplaceOptions = {},
): Promise<Record<string, number>> {
  const selected = IMPORT_TABLES.filter((t) => plan.has(t.table));
  assertCascadeSafe(selected.map((t) => t.table));

  for (const { table } of [...selected].reverse()) {
    try {
      await tx.execute(`DELETE FROM \`${table}\``);
    } catch (err) {
      if (isForeignKeyError(err)) {
        throw new DomainError(
          'IMPORT',
          `Impossibile sostituire «${table}»: contiene dati usati da altre tabelle non incluse. Includi anche le tabelle che la usano.`,
        );
      }
      throw err;
    }
  }

  const counts: Record<string, number> = {};
  for (const spec of selected) {
    let rows = plan.get(spec.table) ?? [];
    if (spec.table === 'etf' && rows.some((r) => r.userID === undefined || r.userID === null)) {
      const userIds = plan.has('user')
        ? (plan.get('user') ?? []).map((u) => Number(u.id))
        : (await tx.query<{ id: number }>('SELECT `id` FROM `user`')).map((u) => Number(u.id));
      const owner = pickEtfOwner(userIds, options.defaultUserId);
      if (owner === null) throw new DomainError('IMPORT', 'Nessun utente a cui assegnare le operazioni ETF: importa anche gli utenti');
      rows = rows.map((r) => (r.userID === undefined || r.userID === null ? { ...r, userID: owner } : r));
    }
    await insertRows(tx, spec, rows);
    counts[spec.table] = rows.length;
  }
  return counts;
}

/** Inserisce righe in una tabella (id conservati), con messaggi d'errore che indicano tabella e record. */
export async function insertRows(tx: Database, spec: ImportTable, rows: RowData[]): Promise<void> {
  const names = spec.columns.map((c) => c.name);
  const sql = `INSERT INTO \`${spec.table}\` (${names.map((c) => `\`${c}\``).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`;
  for (const [i, source] of rows.entries()) {
    const row = prepareRow(spec.table, source);
    try {
      await tx.execute(sql, names.map((c) => toSqlValue(row[c])));
    } catch (err) {
      throw new DomainError('IMPORT', `Tabella «${spec.table}», record ${i + 1}: ${describeSqlError(err)}`);
    }
  }
}
