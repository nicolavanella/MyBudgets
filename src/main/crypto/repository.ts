import type { CryptoOperation, CryptoOperationInput, CryptoOperationType } from '../../shared/types';
import { nowSql, type Database, type SqlValue } from '../db/database';
import { notFoundError, validationError } from '../errors';
import { isValidIsoDate } from '../repositories/crudRepository';
import { round8 } from './calc';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Simbolo: lettere/numeri (più `.`, `_`, `-`), massimo 20 caratteri, sempre maiuscolo. */
export const SYMBOL_RE = /^[A-Z0-9][A-Z0-9._-]{0,19}$/;

const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function parseNumber(raw: unknown, label: string, field: string): number {
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n)) throw validationError(`${label}: numero non valido`, field);
  return n;
}

export type CleanCryptoOperation = Omit<CryptoOperation, 'id' | 'userID'>;

/**
 * Valida e normalizza una operazione crypto. Subtotale e totale si calcolano QUI, non si fidano del client:
 *  - subtotale = prezzo × quantità;
 *  - BUY: totale = subtotale + commissione;
 *  - SELL: totale = subtotale − commissione (il netto incassato).
 * Prezzo e quantità ammettono fino a 8 decimali; gli importi in euro 2.
 */
export function parseCryptoOperation(input: CryptoOperationInput): CleanCryptoOperation {
  const date = String(input.date ?? '').trim();
  if (!isValidIsoDate(date)) throw validationError('Data: data non valida (AAAA-MM-GG)', 'date');

  const kind = String(input.operation ?? '').trim().toUpperCase();
  if (kind !== 'BUY' && kind !== 'SELL') throw validationError('Operazione: scegli Acquisto o Vendita', 'operation');

  const platform = isEmpty(input.platform) ? '' : String(input.platform).trim();
  if (platform.length > 50) throw validationError('Piattaforma: massimo 50 caratteri', 'platform');

  const name = String(input.name ?? '').trim();
  if (!name) throw validationError('Nome è obbligatorio', 'name');
  if (name.length > 100) throw validationError('Nome: massimo 100 caratteri', 'name');

  const symbol = String(input.symbol ?? '').trim().toUpperCase();
  if (!symbol) throw validationError('Simbolo è obbligatorio', 'symbol');
  if (!SYMBOL_RE.test(symbol)) throw validationError('Simbolo non valido: lettere e numeri, massimo 20 caratteri (es. BTC)', 'symbol');

  const price = round8(parseNumber(input.price, 'Prezzo', 'price'));
  if (price <= 0) throw validationError('Prezzo: deve essere maggiore di zero', 'price');
  const quantity = round8(parseNumber(input.quantity, 'Quantità', 'quantity'));
  if (quantity <= 0) throw validationError('Quantità: deve essere maggiore di zero', 'quantity');

  const fee = isEmpty(input.fee) ? 0 : round2(parseNumber(input.fee, 'Commissione', 'fee'));
  if (fee < 0) throw validationError('Commissione: non può essere negativa', 'fee');

  const tagsText = isEmpty(input.tags) ? '' : String(input.tags).trim();
  if (tagsText.length > 255) throw validationError('Tag: massimo 255 caratteri', 'tags');

  const subtotal = round2(price * quantity);
  if (kind === 'SELL' && fee > subtotal) throw validationError("La commissione supera l'importo della vendita", 'fee');
  const total = round2(kind === 'SELL' ? subtotal - fee : subtotal + fee);

  return { date, operation: kind as CryptoOperationType, platform, name, symbol, price, quantity, subtotal, fee, total, tags: tagsText || null };
}

export interface CryptoPriceRow {
  symbol: string;
  price: number | null;
  price_date: string | null;
  currency: string | null;
  ticker: string | null;
  exchange: string | null;
  updated_at: string;
}

const COLUMNS = '`id`,`userID`,`date`,`operation`,`platform`,`name`,`symbol`,`price`,`quantity`,`subtotal`,`fee`,`total`,`tags`';

/** Operazioni crypto (sempre filtrate per utente) e tabella comune dei prezzi `crypto_price`. */
export class CryptoRepository {
  constructor(private readonly db: Database) {}

  list(userId: number): Promise<CryptoOperation[]> {
    return this.db.query<CryptoOperation>(`SELECT ${COLUMNS} FROM \`crypto\` WHERE \`userID\` = ? ORDER BY \`date\`, \`id\``, [userId]);
  }

  get(userId: number, id: number): Promise<CryptoOperation | undefined> {
    return this.db.queryOne<CryptoOperation>(`SELECT ${COLUMNS} FROM \`crypto\` WHERE \`id\` = ? AND \`userID\` = ?`, [id, userId]);
  }

  async create(userId: number, input: CryptoOperationInput): Promise<CryptoOperation> {
    const c = parseCryptoOperation(input);
    const res = await this.db.execute(
      'INSERT INTO `crypto` (`userID`,`date`,`operation`,`platform`,`name`,`symbol`,`price`,`quantity`,`subtotal`,`fee`,`total`,`tags`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      [userId, c.date, c.operation, c.platform, c.name, c.symbol, c.price, c.quantity, c.subtotal, c.fee, c.total, c.tags],
    );
    return (await this.get(userId, res.lastInsertId)) as CryptoOperation;
  }

  async update(userId: number, id: number, input: CryptoOperationInput): Promise<CryptoOperation> {
    if (!(await this.get(userId, id))) throw notFoundError('Operazione non trovata');
    const c = parseCryptoOperation(input);
    await this.db.execute(
      'UPDATE `crypto` SET `date`=?,`operation`=?,`platform`=?,`name`=?,`symbol`=?,`price`=?,`quantity`=?,`subtotal`=?,`fee`=?,`total`=?,`tags`=? WHERE `id`=? AND `userID`=?',
      [c.date, c.operation, c.platform, c.name, c.symbol, c.price, c.quantity, c.subtotal, c.fee, c.total, c.tags, id, userId],
    );
    return (await this.get(userId, id)) as CryptoOperation;
  }

  async delete(userId: number, id: number): Promise<void> {
    const res = await this.db.execute('DELETE FROM `crypto` WHERE `id` = ? AND `userID` = ?', [id, userId]);
    if (res.changes === 0) throw notFoundError('Operazione non trovata');
  }

  // ── prezzi (tabella comune a tutti gli utenti) ──

  listPrices(): Promise<CryptoPriceRow[]> {
    return this.db.query<CryptoPriceRow>('SELECT `symbol`,`price`,`price_date`,`currency`,`ticker`,`exchange`,`updated_at` FROM `crypto_price`');
  }

  /**
   * Inserisce o aggiorna la riga di un simbolo. Aggiorna solo i campi forniti: salvare solo il ticker non
   * cancella l'ultimo prezzo; salvare un prezzo imposta anche data, valuta e borsa indicate.
   */
  async upsertPrice(
    tx: Database,
    row: { symbol: string; ticker?: string | null; price?: number | null; priceDate?: string | null; currency?: string | null; exchange?: string | null },
    now: Date,
  ): Promise<void> {
    const existing = await tx.queryOne('SELECT `symbol` FROM `crypto_price` WHERE `symbol` = ?', [row.symbol]);
    const stamp = nowSql(now);
    if (!existing) {
      await tx.execute(
        'INSERT INTO `crypto_price` (`symbol`,`price`,`price_date`,`currency`,`ticker`,`exchange`,`updated_at`) VALUES (?,?,?,?,?,?,?)',
        [row.symbol, row.price ?? null, row.priceDate ?? null, row.currency ?? null, row.ticker ?? null, row.exchange ?? null, stamp],
      );
      return;
    }
    const sets: string[] = [];
    const params: SqlValue[] = [];
    const set = (col: string, value: SqlValue) => { sets.push(`\`${col}\` = ?`); params.push(value); };
    if (row.ticker !== undefined) set('ticker', row.ticker);
    if (row.price !== undefined && row.price !== null) {
      set('price', row.price);
      set('price_date', row.priceDate ?? null);
      if (row.currency !== undefined) set('currency', row.currency);
      if (row.exchange !== undefined) set('exchange', row.exchange);
    }
    set('updated_at', stamp);
    await tx.execute(`UPDATE \`crypto_price\` SET ${sets.join(', ')} WHERE \`symbol\` = ?`, [...params, row.symbol]);
  }
}
