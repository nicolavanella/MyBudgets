import { describe, expect, it } from 'vitest';
import { filterSuggestions, MAX_SUGGESTIONS } from '../src/renderer/lib/autocomplete';
import { formatCryptoPrice, formatCryptoQuantity } from '../src/renderer/lib/format';

const opts = (...values: string[]) => values.map((value) => ({ value }));

describe('completamento automatico: filtro dei suggerimenti (F31)', () => {
  it('con il campo vuoto non propone nulla', () => {
    expect(filterSuggestions(opts('Caffè', 'Cena'), '')).toEqual([]);
    expect(filterSuggestions(opts('Caffè'), '   ')).toEqual([]);
  });

  it('ignora maiuscole e accenti', () => {
    expect(filterSuggestions(opts('Caffè al bar'), 'CAFFE').map((o) => o.value)).toEqual(['Caffè al bar']);
  });

  it('prima le voci che iniziano col testo, poi quelle che lo contengono', () => {
    const r = filterSuggestions(opts('Pizza e birra', 'Birra', 'Biretta'), 'bir').map((o) => o.value);
    expect(r).toEqual(['Birra', 'Biretta', 'Pizza e birra']);
  });

  it('non ripropone la voce identica a ciò che è scritto, né doppioni', () => {
    expect(filterSuggestions(opts('Cena', 'cena', 'Cena fuori'), 'cena').map((o) => o.value)).toEqual(['Cena fuori']);
    expect(filterSuggestions(opts('Cena fuori', 'cena FUORI'), 'cen').map((o) => o.value)).toEqual(['Cena fuori']);
  });

  it('mostra al massimo %d voci e conserva i suggerimenti secondari'.replace('%d', String(MAX_SUGGESTIONS)), () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ value: `Spesa ${i}`, hint: `d${i}` }));
    const r = filterSuggestions(many, 'spesa');
    expect(r).toHaveLength(MAX_SUGGESTIONS);
    expect(r[0]).toEqual({ value: 'Spesa 0', hint: 'd0' });
  });

  it('nessuna corrispondenza = nessun suggerimento', () => {
    expect(filterSuggestions(opts('Cena'), 'xyz')).toEqual([]);
  });
});

describe('formattazione crypto', () => {
  it('quantità fino a 8 decimali, prezzo da 2 a 8 decimali', () => {
    expect(formatCryptoQuantity(0.00000001)).toBe('0,00000001');
    expect(formatCryptoQuantity(1234.5)).toBe('1.234,5');
    expect(formatCryptoPrice(40000)).toMatch(/^40\.000,00\s?€$/);
    expect(formatCryptoPrice(0.00001234)).toMatch(/^0,00001234\s?€$/);
    expect(formatCryptoPrice(null)).toBe('');
  });
});
