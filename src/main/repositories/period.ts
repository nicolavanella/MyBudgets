import type { Period } from '../../shared/types';
import { validationError } from '../errors';

export interface DateRange {
  /** Inizio incluso, 'YYYY-MM-DD'. */
  from: string;
  /** Fine ESCLUSA, 'YYYY-MM-DD'. */
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Converte un periodo in un intervallo di date [from, to).
 *
 * Si usano confronti su intervallo invece di funzioni SQL (MONTH()/YEAR()):
 * sono portabili tra SQLite e MySQL e possono sfruttare gli indici.
 * Ritorna `null` per il periodo "tutto".
 */
export function periodRange(period: Period): DateRange | null {
  if (period.filter === 'all') return null;
  const { year, month } = period;
  if (!Number.isInteger(year) || year < 1900 || year > 9999) {
    throw validationError('Anno non valido', 'year');
  }
  if (period.filter === 'year') {
    return { from: `${year}-01-01`, to: `${year + 1}-01-01` };
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw validationError('Mese non valido', 'month');
  }
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  return { from: `${year}-${pad(month)}-01`, to: `${next.y}-${pad(next.m)}-01` };
}

/** Frammento SQL " AND `col` >= ? AND `col` < ?" (vuoto per "tutto"). */
export function dateClause(column: string, range: DateRange | null): { sql: string; params: string[] } {
  if (!range) return { sql: '', params: [] };
  return { sql: ` AND ${column} >= ? AND ${column} < ?`, params: [range.from, range.to] };
}
