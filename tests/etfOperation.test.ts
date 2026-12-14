import { describe, expect, it } from 'vitest';
import { ISIN_RE, parseOperation } from '../src/main/etf/repository';
import type { EtfOperationInput } from '../src/shared/types';

const base: EtfOperationInput = {
  data_operazione: '2026-10-05', operazione: 'ACQUISTO', broker: 'DEGIRO', titolo: 'iShares Core MSCI World', isin: 'IE00B4L5Y983',
  prezzo: 100.5, quantita: 4, commissione: 1,
};
const bad = (patch: Partial<EtfOperationInput>) => parseOperation({ ...base, ...patch });

describe('validazione e totali delle operazioni ETF (F29)', () => {
  it('acquisto: subtotale = prezzo × quantità, totale = subtotale + commissione', () => {
    expect(parseOperation(base)).toMatchObject({ sub_totale: 402, totale: 403, commissione: 1, cambio: null, tags: null, operazione: 'ACQUISTO' });
  });

  it('vendita: il totale è il netto incassato (subtotale − commissione)', () => {
    expect(parseOperation({ ...base, operazione: 'VENDITA' })).toMatchObject({ sub_totale: 402, totale: 401 });
  });

  it('i totali del client non vengono usati: si ricalcolano sempre', () => {
    const c = parseOperation({ ...base, sub_totale: 1, totale: 2 } as EtfOperationInput);
    expect(c.sub_totale).toBe(402);
    expect(c.totale).toBe(403);
  });

  it('normalizza: ISIN e operazione in maiuscolo, spazi tolti, virgola decimale, broker predefinito, tag vuoti = nessun tag', () => {
    const c = parseOperation({ ...base, isin: ' ie00b4l5y983 ', operazione: 'vendita', broker: '  ', titolo: '  Nome  ', prezzo: '100,5', quantita: '4', commissione: '', tags: '  ' });
    expect(c).toMatchObject({ isin: 'IE00B4L5Y983', operazione: 'VENDITA', broker: 'DEGIRO', titolo: 'Nome', prezzo: 100.5, commissione: 0, tags: null });
    expect(parseOperation({ ...base, tags: ' pensione, lungo ' }).tags).toBe('pensione, lungo');
  });

  it('arrotonda: importi a 2 decimali, prezzo/quantità/cambio a 6', () => {
    const c = parseOperation({ ...base, prezzo: 10.123456789, quantita: 0.3333333333, cambio: 1.0987654321, commissione: 1.005 });
    expect(c.prezzo).toBe(10.123457);
    expect(c.quantita).toBe(0.333333);
    expect(c.cambio).toBe(1.098765);
    expect(c.sub_totale).toBe(3.37);
    expect(c.commissione).toBe(1.01);
  });

  it('cambio facoltativo: vuoto = nessun cambio; se indicato deve essere positivo', () => {
    expect(parseOperation({ ...base, cambio: '' }).cambio).toBeNull();
    expect(parseOperation({ ...base, cambio: null }).cambio).toBeNull();
    expect(parseOperation({ ...base, cambio: 1.08 }).cambio).toBe(1.08);
    expect(() => bad({ cambio: 0 })).toThrow(/Cambio.*maggiore di zero/);
    expect(() => bad({ cambio: 'x' })).toThrow(/Cambio: numero non valido/);
  });

  it('rifiuta i dati non validi indicando il campo', () => {
    const field = (patch: Partial<EtfOperationInput>) => { try { bad(patch); } catch (e) { return (e as { field?: string }).field; } return undefined; };
    expect(field({ data_operazione: '2026-02-30' })).toBe('data_operazione');
    expect(field({ data_operazione: '05/10/2026' })).toBe('data_operazione');
    expect(field({ operazione: 'REGALO' })).toBe('operazione');
    expect(field({ titolo: ' ' })).toBe('titolo');
    expect(field({ titolo: 'x'.repeat(256) })).toBe('titolo');
    expect(field({ broker: 'x'.repeat(51) })).toBe('broker');
    expect(field({ isin: '' })).toBe('isin');
    expect(field({ isin: 'IE00B4L5Y98' })).toBe('isin'); // 11 caratteri
    expect(field({ isin: '1E00B4L5Y983' })).toBe('isin'); // non inizia con due lettere
    expect(field({ isin: 'IE00B4L5Y98X' })).toBe('isin'); // non finisce con una cifra
    expect(field({ prezzo: 0 })).toBe('prezzo');
    expect(field({ prezzo: -5 })).toBe('prezzo');
    expect(field({ prezzo: 'abc' })).toBe('prezzo');
    expect(field({ quantita: 0 })).toBe('quantita');
    expect(field({ quantita: '' })).toBe('quantita');
    expect(field({ commissione: -1 })).toBe('commissione');
    expect(field({ tags: 'x'.repeat(256) })).toBe('tags');
  });

  it('una vendita con commissione superiore all\'importo è rifiutata', () => {
    expect(() => bad({ operazione: 'VENDITA', prezzo: 1, quantita: 1, commissione: 5 })).toThrow(/commissione supera/);
    expect(() => bad({ operazione: 'ACQUISTO', prezzo: 1, quantita: 1, commissione: 5 })).not.toThrow(); // per gli acquisti non è un problema
  });

  it('formato ISIN: 2 lettere, 9 lettere/numeri, 1 cifra', () => {
    for (const ok of ['IE00B4L5Y983', 'LU1900066033', 'US0378331005']) expect(ISIN_RE.test(ok), ok).toBe(true);
    for (const no of ['', 'ie00b4l5y983', 'IE00B4L5Y98', 'IE00B4L5Y9834', 'IE00B4L5Y98A']) expect(ISIN_RE.test(no), no).toBe(false);
  });
});
