import { describe, expect, it } from 'vitest';
import { dateClause, periodRange } from '../src/main/repositories/period';

describe('periodRange', () => {
  it('mese: intervallo [primo giorno, primo giorno del mese dopo)', () => {
    expect(periodRange({ filter: 'month', month: 3, year: 2026 })).toEqual({ from: '2026-03-01', to: '2026-04-01' });
  });
  it('mese di dicembre: passa all\'anno successivo', () => {
    expect(periodRange({ filter: 'month', month: 12, year: 2026 })).toEqual({ from: '2026-12-01', to: '2027-01-01' });
  });
  it('anno: intero anno', () => {
    expect(periodRange({ filter: 'year', month: 5, year: 2026 })).toEqual({ from: '2026-01-01', to: '2027-01-01' });
  });
  it('tutto: nessun intervallo', () => {
    expect(periodRange({ filter: 'all', month: 1, year: 2026 })).toBeNull();
  });
  it('rifiuta mese o anno non validi', () => {
    expect(() => periodRange({ filter: 'month', month: 13, year: 2026 })).toThrow(/Mese/);
    expect(() => periodRange({ filter: 'year', month: 1, year: 12 })).toThrow(/Anno/);
  });
});

describe('dateClause', () => {
  it('produce frammento e parametri', () => {
    expect(dateClause('`date`', { from: '2026-01-01', to: '2027-01-01' })).toEqual({
      sql: ' AND `date` >= ? AND `date` < ?',
      params: ['2026-01-01', '2027-01-01'],
    });
  });
  it('è vuoto senza intervallo', () => {
    expect(dateClause('`date`', null)).toEqual({ sql: '', params: [] });
  });
});
