import type { WealthRow } from '../../shared/types';
import { nowSql, type Database } from '../db/database';
import { notFoundError, validationError } from '../errors';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function checkYear(year: number) {
  if (!Number.isInteger(year) || year < 1900 || year > 9999) throw validationError('Anno non valido', 'year');
}
function checkAmount(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isFinite(n)) throw validationError(`${label}: numero non valido`);
  return round2(n);
}

/**
 * Patrimonio annuale (tabella `wealth`, chiave composta userID+anno).
 *
 * `saveSnapshot` replica il comportamento dell'app PHP: salvare più volte lo
 * stesso anno aggiorna l'importo e tiene traccia di minimo e massimo storici
 * (invece di ON DUPLICATE KEY, non portabile, si usa select + insert/update).
 */
export class WealthRepository {
  constructor(private readonly db: Database) {}

  async list(userId: number): Promise<WealthRow[]> {
    return this.db.query<WealthRow>(
      'SELECT `userID`, `year`, `amount`, `min_amount`, `max_amount`, `moved_money` FROM `wealth` WHERE `userID` = ? ORDER BY `year` DESC',
      [userId],
    );
  }

  async get(userId: number, year: number): Promise<WealthRow | undefined> {
    return this.db.queryOne<WealthRow>(
      'SELECT `userID`, `year`, `amount`, `min_amount`, `max_amount`, `moved_money` FROM `wealth` WHERE `userID` = ? AND `year` = ?',
      [userId, year],
    );
  }

  async saveSnapshot(userId: number, year: number, amount: number): Promise<WealthRow> {
    checkYear(year);
    const value = checkAmount(amount, 'Importo');
    await this.db.transaction(async (tx) => {
      const existing = await new WealthRepository(tx).get(userId, year);
      if (!existing) {
        await tx.execute(
          'INSERT INTO `wealth` (`userID`,`year`,`amount`,`min_amount`,`max_amount`) VALUES (?,?,?,?,?)',
          [userId, year, value, value, value],
        );
      } else {
        await tx.execute(
          'UPDATE `wealth` SET `amount` = ?, `min_amount` = ?, `max_amount` = ?, `updated_at` = ? WHERE `userID` = ? AND `year` = ?',
          [value, Math.min(existing.min_amount, value), Math.max(existing.max_amount, value), nowSql(), userId, year],
        );
      }
    });
    return (await this.get(userId, year)) as WealthRow;
  }

  /** Correzione manuale dei valori di un anno. */
  async update(
    userId: number,
    year: number,
    data: Partial<Pick<WealthRow, 'amount' | 'min_amount' | 'max_amount' | 'moved_money'>>,
  ): Promise<WealthRow> {
    checkYear(year);
    const existing = await this.get(userId, year);
    if (!existing) throw notFoundError('Patrimonio dell\'anno non trovato');

    const next = {
      amount: data.amount === undefined ? existing.amount : checkAmount(data.amount, 'Importo'),
      min_amount: data.min_amount === undefined ? existing.min_amount : checkAmount(data.min_amount, 'Minimo'),
      max_amount: data.max_amount === undefined ? existing.max_amount : checkAmount(data.max_amount, 'Massimo'),
      moved_money: data.moved_money === undefined ? existing.moved_money : checkAmount(data.moved_money, 'Denaro movimentato'),
    };
    if (next.min_amount > next.max_amount) throw validationError('Il minimo non può superare il massimo');

    await this.db.execute(
      'UPDATE `wealth` SET `amount` = ?, `min_amount` = ?, `max_amount` = ?, `moved_money` = ?, `updated_at` = ? WHERE `userID` = ? AND `year` = ?',
      [next.amount, next.min_amount, next.max_amount, next.moved_money, nowSql(), userId, year],
    );
    return (await this.get(userId, year)) as WealthRow;
  }

  async delete(userId: number, year: number): Promise<void> {
    const res = await this.db.execute('DELETE FROM `wealth` WHERE `userID` = ? AND `year` = ?', [userId, year]);
    if (res.changes === 0) throw notFoundError('Patrimonio dell\'anno non trovato');
  }
}
