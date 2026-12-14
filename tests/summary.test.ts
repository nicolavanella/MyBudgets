import { describe, expect, it } from 'vitest';
import { buildSummary, monthsForAverage } from '../src/main/repositories/summary';

const row = (date: string, amount: number, categoryID: number, categoryName: string, categoryPriority: number) => ({
  date, amount, categoryID, categoryName, categoryPriority,
});

describe('monthsForAverage', () => {
  const now = new Date(2026, 9, 15); // ottobre 2026
  it('mese = 1', () => expect(monthsForAverage({ filter: 'month', month: 3, year: 2026 }, [], now)).toBe(1));
  it('anno corrente = mesi trascorsi', () => expect(monthsForAverage({ filter: 'year', month: 1, year: 2026 }, [], now)).toBe(10));
  it('anno passato = 12', () => expect(monthsForAverage({ filter: 'year', month: 1, year: 2025 }, [], now)).toBe(12));
  it('tutto = mesi tra prima e ultima operazione inclusi', () => {
    const rows = [{ date: '2025-11-20' }, { date: '2026-02-01' }];
    expect(monthsForAverage({ filter: 'all', month: 1, year: 2026 }, rows, now)).toBe(4);
  });
  it('tutto senza righe = 1', () => expect(monthsForAverage({ filter: 'all', month: 1, year: 2026 }, [], now)).toBe(1));
});

describe('buildSummary', () => {
  const now = new Date(2026, 9, 15);
  const rows = [
    row('2026-01-05', 600, 1, 'Affitto', 0),
    row('2026-02-05', 600, 1, 'Affitto', 0),
    row('2026-02-10', 200, 2, 'Svago', 1),
    row('2026-03-10', 0, 3, 'Vuota', 1),
  ];
  const s = buildSummary(rows, { filter: 'year', month: 1, year: 2026 }, now);

  it('totali e conteggi', () => {
    expect(s.count).toBe(4);
    expect(s.total).toBe(1400);
    expect(s.months).toBe(10);
  });
  it('per categoria: ordinate per importo, escluse quelle a zero', () => {
    expect(s.byCategory.map((c) => c.categoryName)).toEqual(['Affitto', 'Svago']);
    expect(s.byCategory[0]).toMatchObject({ amount: 1200, count: 2, avgPerMonth: 120, pct: 85.71 });
  });
  it('per priorità: 0 = principali, resto = extra', () => {
    expect(s.byPriority.principali).toMatchObject({ amount: 1200, count: 2 });
    expect(s.byPriority.extra).toMatchObject({ amount: 200, count: 2 });
    expect(s.byPriority.principali.pct + s.byPriority.extra.pct).toBeCloseTo(100, 1);
  });
  it('senza dati: tutto a zero, nessuna divisione per zero', () => {
    const e = buildSummary([], { filter: 'month', month: 1, year: 2026 }, now);
    expect(e).toMatchObject({ count: 0, total: 0, byCategory: [] });
    expect(e.byPriority.extra.pct).toBe(0);
  });
});
