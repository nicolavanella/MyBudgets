import { describe, expect, it } from 'vitest';
import { defaultPeriod, formatDate, formatDateTimeUtc, formatMoney, formatNumber, formatSize, lookupLabel, todayIso, yearOptions } from '../src/renderer/lib/format';
import type { Lookups } from '../src/shared/types';

// Intl può usare spazi non separabili: li normalizziamo per confronti stabili.
const norm = (s: string) => s.replace(/\u00a0/g, ' ');

describe('formattazione (UI)', () => {
  it('importi all\'italiana', () => {
    expect(norm(formatMoney(1234.5))).toBe('1.234,50 €');
    expect(formatMoney(null)).toBe('');
    expect(formatMoney('abc')).toBe('abc');
  });
  it('valuta sconosciuta: numero + codice', () => {
    expect(norm(formatMoney(10, 'XX'))).toContain('10,00');
  });
  it('numeri', () => {
    expect(formatNumber(1234.567)).toBe('1.234,57');
    expect(formatNumber(undefined)).toBe('');
  });
  it('date', () => {
    expect(formatDate('2026-10-05')).toBe('05/10/2026');
    expect(formatDate('2026-10-05 10:00:00')).toBe('05/10/2026');
    expect(formatDate(null)).toBe('');
  });
  it('oggi e periodo di default', () => {
    const d = new Date(2026, 10, 7);
    expect(todayIso(d)).toBe('2026-11-07');
    expect(defaultPeriod('year', d)).toEqual({ filter: 'year', month: 11, year: 2026 });
  });
  describe('anni selezionabili (dal primo anno con una voce a un anno nel futuro)', () => {
    const now = new Date(2026, 11, 15);
    it('parte dall\'anno della prima voce e arriva a un anno nel futuro', () => {
      expect(yearOptions(2022, now)).toEqual([2022, 2023, 2024, 2025, 2026, 2027]);
      expect(yearOptions(2026, now)).toEqual([2026, 2027]);
      expect(yearOptions(2010, now)).toHaveLength(18);
      expect(yearOptions(2010, now)[0]).toBe(2010);
      expect(yearOptions(2010, now).at(-1)).toBe(2027);
    });
    it('senza voci: anno corrente e prossimo; senza argomenti usa la data di oggi', () => {
      expect(yearOptions(null, now)).toEqual([2026, 2027]);
      const y = new Date().getFullYear();
      expect(yearOptions()).toEqual([y, y + 1]);
    });
    it('l\'anno corrente c\'è sempre, anche se la prima voce è futura', () => {
      expect(yearOptions(2028, now)).toEqual([2026, 2027, 2028]);
    });
    it('l\'anno già selezionato resta tra le opzioni, anche fuori intervallo', () => {
      expect(yearOptions(2024, now, 2020)).toEqual([2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027]);
      expect(yearOptions(2024, now, 2030)).toEqual([2024, 2025, 2026, 2027, 2028, 2029, 2030]);
      expect(yearOptions(2024, now, 2025)).toEqual([2024, 2025, 2026, 2027]);
    });
    it('valori non validi vengono ignorati', () => {
      expect(yearOptions(Number.NaN, now)).toEqual([2026, 2027]);
      expect(yearOptions(2025.5, now)).toEqual([2026, 2027]);
    });
    it('ordine crescente e senza doppioni', () => {
      const y = yearOptions(2019, now, 2023);
      expect(y).toEqual([...new Set(y)].sort((a, b) => a - b));
    });
  });
  it('etichette delle anagrafiche', () => {
    const l: Lookups = {
      accounts: [{ id: 1, name: 'Conto', currency: 'EUR' }],
      categories: [{ id: 2, name: 'Affitto', groupID: 1, groupName: 'Casa', priority: 0 }],
      categoryGroups: [{ id: 1, name: 'Casa' }], payers: [{ id: 5, name: 'ACME' }], currencies: [],
    };
    expect(lookupLabel(l, 'account', 1)).toBe('Conto');
    expect(lookupLabel(l, 'category', '2')).toBe('Affitto');
    expect(lookupLabel(l, 'payer', 5)).toBe('ACME');
    expect(lookupLabel(l, 'account', 99)).toBe('#99');
    expect(lookupLabel(l, 'currency', 'EUR')).toBe('EUR');
    expect(lookupLabel(null, 'account', 1)).toBe('');
  });

  it('dimensione dei file', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(1023)).toBe('1023 B');
    expect(formatSize(1536)).toBe('1,5 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5,0 MB');
    expect(formatSize(3 * 1024 ** 3)).toBe('3,0 GB');
    expect(formatSize(-1)).toBe('');
  });
  it('data e ora UTC mostrate in ora locale; valori vuoti o non validi non rompono', () => {
    const text = formatDateTimeUtc('2026-11-10 17:30:00');
    expect(text).toMatch(/10\/11\/2026/);
    expect(formatDateTimeUtc('')).toBe('');
    expect(formatDateTimeUtc(null)).toBe('');
    expect(formatDateTimeUtc('boh')).toBe('boh');
  });
});
