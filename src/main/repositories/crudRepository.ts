import { categoryAllowed, CATEGORY_TYPE_LABELS, isCategoryType } from '../../shared/categoryTypes';
import { ENTITIES, type EntityKey, type EntityMeta, type FieldMeta, type LookupKey } from '../../shared/entities';
import type { Period, Row } from '../../shared/types';
import { isForeignKeyError, nowSql, type Database, type SqlValue } from '../db/database';
import { inUseError, notFoundError, validationError } from '../errors';
import { dateClause, periodRange } from './period';

/** Tabella e chiave di ogni anagrafica referenziabile, per i controlli di esistenza. */
const LOOKUP_TABLES: Record<LookupKey, { table: string; idColumn: string; userScoped: boolean; label: string }> = {
  account: { table: 'account', idColumn: 'id', userScoped: true, label: 'Conto' },
  category: { table: 'category', idColumn: 'id', userScoped: false, label: 'Categoria' },
  payer: { table: 'payers', idColumn: 'id', userScoped: true, label: 'Pagatore' },
  currency: { table: 'currency', idColumn: 'code', userScoped: false, label: 'Valuta' },
  categorygroup: { table: 'categorygroup', idColumn: 'id', userScoped: false, label: 'Gruppo' },
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** Converte un valore in numero accettando anche la virgola decimale ("12,50"). */
function parseNumber(raw: unknown, field: FieldMeta): number {
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n)) throw validationError(`${field.label}: numero non valido`, field.name);
  return n;
}

/** Regole che coinvolgono più campi insieme. */
/** Tipologie dei conti: per ogni tipo, la colonna «usato per» e quella «predefinito». */
const ACCOUNT_TYPES = [
  { use: 'useForIncome', def: 'isDefaultIncome', label: 'le entrate' },
  { use: 'useForExpense', def: 'isDefaultExpense', label: 'le spese' },
  { use: 'useForSaving', def: 'isDefaultSaving', label: 'i risparmi' },
  { use: 'useForInvestment', def: 'isDefaultInvestment', label: 'gli investimenti' },
] as const;

function crossFieldRules(meta: EntityMeta, data: Row): void {
  if (meta.key === 'account') {
    // Un conto non usato per un tipo di voce non può esserne il predefinito. `use*` assente = usato (default del database).
    for (const t of ACCOUNT_TYPES) {
      const used = data[t.use] === undefined || data[t.use] === null ? 1 : data[t.use];
      if (data[t.def] === 1 && used === 0) {
        throw validationError(`Un conto non usato per ${t.label} non può essere il predefinito per ${t.label}`, t.def);
      }
    }
  }
  if (meta.key === 'accounttransfer') {
    if (data.fromAccountID !== undefined && data.fromAccountID === data.toAccountID) {
      throw validationError('Il conto di origine e quello di destinazione devono essere diversi', 'toAccountID');
    }
    if (typeof data.amount === 'number' && data.amount <= 0) {
      throw validationError("L'importo del trasferimento deve essere maggiore di zero", 'amount');
    }
  }
}

/** Colonne «conto predefinito» dei conti: per ciascuna esiste al massimo un conto per utente. */
const DEFAULT_FLAGS = ['isDefaultIncome', 'isDefaultExpense', 'isDefaultSaving', 'isDefaultInvestment'] as const;

/** True se si sta salvando un conto con almeno un flag «predefinito» attivo. */
function clearsDefaults(key: EntityKey, clean: Row): boolean {
  return key === 'account' && DEFAULT_FLAGS.some((flag) => clean[flag] === 1);
}

/** Toglie il flag «predefinito» a tutti gli altri conti dell'utente, per i flag che il conto salvato attiva. */
async function clearOtherDefaults(tx: Database, userId: number, clean: Row, exceptId?: number): Promise<void> {
  for (const flag of DEFAULT_FLAGS) {
    if (clean[flag] !== 1) continue;
    await tx.execute(
      `UPDATE \`account\` SET \`${flag}\` = 0 WHERE \`userID\` = ? AND \`${flag}\` = 1 AND \`id\` <> ?`,
      [userId, exceptId ?? -1],
    );
  }
}

/**
 * Repository generico CRUD guidato dai metadati (`ENTITIES`).
 *
 * Tutte le query sono parametrizzate; i nomi di tabella/colonna provengono
 * solo dai metadati, mai dall'input. Le entità "per-utente" sono sempre
 * filtrate per `userID`, così un utente non può leggere né toccare i dati
 * di un altro (importante in vista del login).
 */
export class CrudRepository {
  constructor(private readonly db: Database) {}

  async list(key: EntityKey, userId: number, period?: Period): Promise<Row[]> {
    const meta = ENTITIES[key];
    const where: string[] = ['1 = 1'];
    const params: SqlValue[] = [];
    if (meta.userScoped) {
      where.push('`userID` = ?');
      params.push(userId);
    }
    let sql = `SELECT * FROM \`${meta.table}\` WHERE ${where.join(' AND ')}`;
    if (period && meta.dateColumn) {
      const clause = dateClause(`\`${meta.dateColumn}\``, periodRange(period));
      sql += clause.sql;
      params.push(...clause.params);
    }
    return this.db.query(`${sql} ORDER BY ${meta.orderBy}`, params);
  }

  async get(key: EntityKey, userId: number, id: number): Promise<Row | undefined> {
    const meta = ENTITIES[key];
    const params: SqlValue[] = [id];
    let sql = `SELECT * FROM \`${meta.table}\` WHERE \`id\` = ?`;
    if (meta.userScoped) {
      sql += ' AND `userID` = ?';
      params.push(userId);
    }
    return this.db.queryOne(sql, params);
  }

  async create(key: EntityKey, userId: number, data: Row): Promise<Row> {
    const meta = ENTITIES[key];
    const clean = await this.validate(meta, userId, data, 'create');
    if (clearsDefaults(key, clean)) {
      // Il conto predefinito è uno solo per tipo: si toglie agli altri e si inserisce, tutto in una transazione.
      return this.db.transaction(async (tx) => {
        await clearOtherDefaults(tx, userId, clean);
        return new CrudRepository(tx).insertClean(key, userId, clean);
      });
    }
    return this.insertClean(key, userId, clean);
  }

  private async insertClean(key: EntityKey, userId: number, clean: Row): Promise<Row> {
    const meta = ENTITIES[key];
    const columns = Object.keys(clean);
    const values: SqlValue[] = columns.map((c) => clean[c] as SqlValue);
    if (meta.userScoped) {
      columns.push('userID');
      values.push(userId);
    }
    const res = await this.db.execute(
      `INSERT INTO \`${meta.table}\` (${columns.map((c) => `\`${c}\``).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      values,
    );
    const created = await this.get(key, userId, res.lastInsertId);
    if (!created) throw new Error('Inserimento non riuscito');
    return created;
  }

  async update(key: EntityKey, userId: number, id: number, data: Row): Promise<Row> {
    const meta = ENTITIES[key];
    const existing = await this.get(key, userId, id);
    if (!existing) throw notFoundError(`${meta.label} non trovato/a`);

    const clean = await this.validate(meta, userId, data, 'update', existing);
    // Le regole tra campi vanno verificate sul risultato finale (esistente + modifiche).
    crossFieldRules(meta, { ...existing, ...clean });

    const columns = Object.keys(clean);
    if (columns.length === 0) return existing;
    if (clearsDefaults(key, clean)) {
      return this.db.transaction(async (tx) => {
        await clearOtherDefaults(tx, userId, clean, id);
        return new CrudRepository(tx).writeUpdate(key, userId, id, clean);
      });
    }
    return this.writeUpdate(key, userId, id, clean);
  }

  private async writeUpdate(key: EntityKey, userId: number, id: number, clean: Row): Promise<Row> {
    const meta = ENTITIES[key];
    const columns = Object.keys(clean);
    // SQLite non ha ON UPDATE CURRENT_TIMESTAMP: aggiorniamo noi `modifiedAt`.
    const sets = columns.map((c) => `\`${c}\` = ?`);
    const params: SqlValue[] = columns.map((c) => clean[c] as SqlValue);
    sets.push('`modifiedAt` = ?');
    params.push(nowSql());

    params.push(id);
    let sql = `UPDATE \`${meta.table}\` SET ${sets.join(', ')} WHERE \`id\` = ?`;
    if (meta.userScoped) {
      sql += ' AND `userID` = ?';
      params.push(userId);
    }
    await this.db.execute(sql, params);
    return (await this.get(key, userId, id)) as Row;
  }

  async delete(key: EntityKey, userId: number, id: number): Promise<void> {
    const meta = ENTITIES[key];
    const params: SqlValue[] = [id];
    let sql = `DELETE FROM \`${meta.table}\` WHERE \`id\` = ?`;
    if (meta.userScoped) {
      sql += ' AND `userID` = ?';
      params.push(userId);
    }
    let changes: number;
    try {
      changes = (await this.db.execute(sql, params)).changes;
    } catch (err) {
      if (isForeignKeyError(err)) {
        throw inUseError(`${meta.label} in uso: eliminare prima i dati che lo/la referenziano`);
      }
      throw err;
    }
    if (changes === 0) throw notFoundError(`${meta.label} non trovato/a`);
  }

  /**
   * Valida e normalizza i dati in ingresso.
   * In creazione applica i default e richiede i campi obbligatori; in modifica
   * considera solo i campi presenti (aggiornamento parziale).
   */
  private async validate(meta: EntityMeta, userId: number, data: Row, mode: 'create' | 'update', existing?: Row): Promise<Row> {
    const out: Row = {};
    for (const field of meta.fields) {
      let raw = data[field.name];
      if (mode === 'create' && raw === undefined && field.default !== undefined) raw = field.default;
      if (mode === 'update' && raw === undefined) continue;

      if (isEmpty(raw) && field.type !== 'bool') {
        if (field.required) throw validationError(`${field.label} è obbligatorio`, field.name);
        out[field.name] = null;
        continue;
      }
      out[field.name] = await this.coerce(field, raw, userId, { meta, existing });
    }
    if (mode === 'create') crossFieldRules(meta, out);
    return out;
  }

  private async coerce(
    field: FieldMeta,
    raw: unknown,
    userId: number,
    ctx: { meta: EntityMeta; existing?: Row },
  ): Promise<SqlValue> {
    switch (field.type) {
      case 'text':
      case 'textarea': {
        const text = String(raw).trim();
        if (field.maxLength && text.length > field.maxLength) {
          throw validationError(`${field.label}: massimo ${field.maxLength} caratteri`, field.name);
        }
        if (field.pattern && !new RegExp(field.pattern).test(text)) {
          throw validationError(field.patternMessage ?? `${field.label}: formato non valido`, field.name);
        }
        return text;
      }
      case 'number':
        return round2(parseNumber(raw, field));
      case 'int': {
        const n = parseNumber(raw, field);
        if (!Number.isInteger(n)) throw validationError(`${field.label}: serve un numero intero`, field.name);
        return n;
      }
      case 'date': {
        const text = String(raw).trim();
        if (!isValidIsoDate(text)) throw validationError(`${field.label}: data non valida (AAAA-MM-GG)`, field.name);
        return text;
      }
      case 'bool': {
        if (raw === true || raw === 1 || raw === '1' || raw === 'true') return 1;
        if (raw === false || raw === 0 || raw === '0' || raw === 'false' || isEmpty(raw)) return 0;
        throw validationError(`${field.label}: valore non valido`, field.name);
      }
      case 'select': {
        // Elenco fisso di valori (es. tipo del gruppo di categorie)
        if (field.options) {
          const text = String(raw).trim();
          if (!field.options.some((o) => o.value === text)) {
            throw validationError(`${field.label}: valore non ammesso`, field.name);
          }
          return text;
        }
        const lookup = LOOKUP_TABLES[field.lookup as LookupKey];
        const value: SqlValue =
          lookup.idColumn === 'code' ? String(raw).trim() : parseNumber(raw, field);
        const params: SqlValue[] = [value];
        let sql = `SELECT 1 AS ok FROM \`${lookup.table}\` WHERE \`${lookup.idColumn}\` = ?`;
        if (lookup.userScoped) {
          sql += ' AND `userID` = ?';
          params.push(userId);
        }
        if (!(await this.db.queryOne(sql, params))) {
          throw validationError(`${field.label}: valore inesistente`, field.name);
        }
        await this.checkCategoryType(field, value as number, ctx);
        return value;
      }
    }
  }

  /**
   * Una spesa accetta solo categorie di gruppi «Spesa» (o Generici), un'entrata
   * solo «Entrata», ecc. Il controllo si applica in creazione e quando la
   * categoria viene CAMBIATA: i record esistenti con una categoria di tipo
   * diverso restano modificabili senza dover cambiare categoria.
   */
  private async checkCategoryType(field: FieldMeta, categoryId: number, ctx: { meta: EntityMeta; existing?: Row }) {
    const required = ctx.meta.categoryType;
    if (field.lookup !== 'category' || !required) return;
    if (ctx.existing && Number(ctx.existing[field.name]) === categoryId) return;
    const row = await this.db.queryOne<{ type: string }>(
      'SELECT g.`type` AS type FROM `category` c JOIN `categorygroup` g ON g.`id` = c.`groupID` WHERE c.`id` = ?',
      [categoryId],
    );
    const groupType = isCategoryType(row?.type) ? row.type : 'ANY';
    if (!categoryAllowed(required, groupType)) {
      throw validationError(
        `${field.label}: non adatta a ${ctx.meta.labelPlural.toLowerCase()} (appartiene a un gruppo di tipo «${CATEGORY_TYPE_LABELS[groupType]}»)`,
        field.name,
      );
    }
  }
}
