import type { EtfOperation, EtfOperationInput, EtfOperationType } from '../../shared/types';
import { nowSql, type Database, type SqlValue } from '../db/database';
import { notFoundError, validationError } from '../errors';
import { isValidIsoDate } from '../repositories/crudRepository';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round6 = (n: number) => Math.round((n + Number.EPSILON) * 1_000_000) / 1_000_000;

export const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function parseNumber(raw: unknown, label: string, field: string): number {
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n)) throw validationError(`${label}: numero non valido`, field);
  return n;
}

export type CleanOperation = Omit<EtfOperation, 'id' | 'userID'>;

/**
 * Valida e normalizza una operazione ETF. Subtotale e totale si calcolano QUI, non si fidano del client:
 *  - subtotale = prezzo × quantità;
 *  - ACQUISTO: totale = subtotale + commissione;
 *  - VENDITA: totale = subtotale − commissione (il netto incassato; il PHP sommava la commissione anche alle vendite).
 */
export function parseOperation(input: EtfOperationInput): CleanOperation {
  const date = String(input.data_operazione ?? '').trim();
  if (!isValidIsoDate(date)) throw validationError('Data: data non valida (AAAA-MM-GG)', 'data_operazione');

  const kind = String(input.operazione ?? '').trim().toUpperCase();
  if (kind !== 'ACQUISTO' && kind !== 'VENDITA') throw validationError('Operazione: scegli Acquisto o Vendita', 'operazione');

  const broker = isEmpty(input.broker) ? 'DEGIRO' : String(input.broker).trim();
  if (broker.length > 50) throw validationError('Broker: massimo 50 caratteri', 'broker');

  const titolo = String(input.titolo ?? '').trim();
  if (!titolo) throw validationError('Strumento è obbligatorio', 'titolo');
  if (titolo.length > 255) throw validationError('Strumento: massimo 255 caratteri', 'titolo');

  const isin = String(input.isin ?? '').trim().toUpperCase();
  if (!isin) throw validationError('ISIN è obbligatorio', 'isin');
  if (!ISIN_RE.test(isin)) throw validationError('ISIN non valido: 12 caratteri (2 lettere, 9 lettere/numeri, 1 cifra)', 'isin');

  const prezzo = round6(parseNumber(input.prezzo, 'Prezzo', 'prezzo'));
  if (prezzo <= 0) throw validationError('Prezzo: deve essere maggiore di zero', 'prezzo');
  const quantita = round6(parseNumber(input.quantita, 'Quantità', 'quantita'));
  if (quantita <= 0) throw validationError('Quantità: deve essere maggiore di zero', 'quantita');

  let cambio: number | null = null;
  if (!isEmpty(input.cambio)) {
    cambio = round6(parseNumber(input.cambio, 'Cambio', 'cambio'));
    if (cambio <= 0) throw validationError('Cambio: deve essere maggiore di zero', 'cambio');
  }

  const commissione = isEmpty(input.commissione) ? 0 : round2(parseNumber(input.commissione, 'Commissione', 'commissione'));
  if (commissione < 0) throw validationError('Commissione: non può essere negativa', 'commissione');

  const tagsText = isEmpty(input.tags) ? '' : String(input.tags).trim();
  if (tagsText.length > 255) throw validationError('Tag: massimo 255 caratteri', 'tags');

  const sub_totale = round2(prezzo * quantita);
  if (kind === 'VENDITA' && commissione > sub_totale) throw validationError('La commissione supera l\'importo della vendita', 'commissione');
  const totale = round2(kind === 'VENDITA' ? sub_totale - commissione : sub_totale + commissione);

  return {
    data_operazione: date, operazione: kind as EtfOperationType, broker, titolo, isin,
    prezzo, quantita, sub_totale, cambio, commissione, totale, tags: tagsText || null,
  };
}

export interface EtfPriceRow {
  isin: string;
  price: number | null;
  price_date: string | null;
  currency: string | null;
  symbol: string | null;
  exchange: string | null;
  updated_at: string;
}

const COLUMNS = '`id`,`userID`,`data_operazione`,`operazione`,`broker`,`titolo`,`isin`,`prezzo`,`quantita`,`sub_totale`,`cambio`,`commissione`,`totale`,`tags`';

/** Operazioni ETF (sempre filtrate per utente) e tabella comune dei prezzi `etf_price`. */
export class EtfRepository {
  constructor(private readonly db: Database) {}

  list(userId: number): Promise<EtfOperation[]> {
    return this.db.query<EtfOperation>(`SELECT ${COLUMNS} FROM \`etf\` WHERE \`userID\` = ? ORDER BY \`data_operazione\`, \`id\``, [userId]);
  }

  get(userId: number, id: number): Promise<EtfOperation | undefined> {
    return this.db.queryOne<EtfOperation>(`SELECT ${COLUMNS} FROM \`etf\` WHERE \`id\` = ? AND \`userID\` = ?`, [id, userId]);
  }

  async create(userId: number, input: EtfOperationInput): Promise<EtfOperation> {
    const c = parseOperation(input);
    const res = await this.db.execute(
      'INSERT INTO `etf` (`userID`,`data_operazione`,`operazione`,`broker`,`titolo`,`isin`,`prezzo`,`quantita`,`sub_totale`,`cambio`,`commissione`,`totale`,`tags`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [userId, c.data_operazione, c.operazione, c.broker, c.titolo, c.isin, c.prezzo, c.quantita, c.sub_totale, c.cambio, c.commissione, c.totale, c.tags],
    );
    return (await this.get(userId, res.lastInsertId)) as EtfOperation;
  }

  async update(userId: number, id: number, input: EtfOperationInput): Promise<EtfOperation> {
    if (!(await this.get(userId, id))) throw notFoundError('Operazione non trovata');
    const c = parseOperation(input);
    await this.db.execute(
      'UPDATE `etf` SET `data_operazione`=?,`operazione`=?,`broker`=?,`titolo`=?,`isin`=?,`prezzo`=?,`quantita`=?,`sub_totale`=?,`cambio`=?,`commissione`=?,`totale`=?,`tags`=? WHERE `id`=? AND `userID`=?',
      [c.data_operazione, c.operazione, c.broker, c.titolo, c.isin, c.prezzo, c.quantita, c.sub_totale, c.cambio, c.commissione, c.totale, c.tags, id, userId],
    );
    return (await this.get(userId, id)) as EtfOperation;
  }

  async delete(userId: number, id: number): Promise<void> {
    const res = await this.db.execute('DELETE FROM `etf` WHERE `id` = ? AND `userID` = ?', [id, userId]);
    if (res.changes === 0) throw notFoundError('Operazione non trovata');
  }

  // ── prezzi (tabella comune a tutti gli utenti) ──

  listPrices(): Promise<EtfPriceRow[]> {
    return this.db.query<EtfPriceRow>('SELECT `isin`,`price`,`price_date`,`currency`,`symbol`,`exchange`,`updated_at` FROM `etf_price`');
  }

  /**
   * Inserisce o aggiorna la riga di un ISIN. Aggiorna solo i campi forniti: salvare solo il ticker non
   * cancella l'ultimo prezzo; salvare un prezzo imposta anche data, valuta e borsa indicate.
   */
  async upsertPrice(
    tx: Database,
    row: { isin: string; symbol?: string | null; price?: number | null; priceDate?: string | null; currency?: string | null; exchange?: string | null },
    now: Date,
  ): Promise<void> {
    const existing = await tx.queryOne('SELECT `isin` FROM `etf_price` WHERE `isin` = ?', [row.isin]);
    const stamp = nowSql(now);
    if (!existing) {
      await tx.execute(
        'INSERT INTO `etf_price` (`isin`,`price`,`price_date`,`currency`,`symbol`,`exchange`,`updated_at`) VALUES (?,?,?,?,?,?,?)',
        [row.isin, row.price ?? null, row.priceDate ?? null, row.currency ?? null, row.symbol ?? null, row.exchange ?? null, stamp],
      );
      return;
    }
    const sets: string[] = [];
    const params: SqlValue[] = [];
    const set = (col: string, value: SqlValue) => { sets.push(`\`${col}\` = ?`); params.push(value); };
    if (row.symbol !== undefined) set('symbol', row.symbol);
    if (row.price !== undefined && row.price !== null) {
      set('price', row.price);
      set('price_date', row.priceDate ?? null);
      if (row.currency !== undefined) set('currency', row.currency);
      if (row.exchange !== undefined) set('exchange', row.exchange);
    }
    set('updated_at', stamp);
    await tx.execute(`UPDATE \`etf_price\` SET ${sets.join(', ')} WHERE \`isin\` = ?`, [...params, row.isin]);
  }
}
