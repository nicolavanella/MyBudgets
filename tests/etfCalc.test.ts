import { describe, expect, it } from 'vitest';
import { buildGroups, buildRecap, daysSince, groupKey, OLD_PRICE_DAYS, type PriceInfo } from '../src/main/etf/calc';
import type { EtfOperation } from '../src/shared/types';

const NOW = new Date('2026-11-13T12:00:00Z');
let nextId = 1;
const op = (o: Partial<EtfOperation>): EtfOperation => ({
  id: nextId++, userID: 3, data_operazione: '2026-01-10', operazione: 'ACQUISTO', broker: 'DEGIRO', titolo: 'ETF Uno', isin: 'IE00B4L5Y983',
  prezzo: 100, quantita: 10, sub_totale: 1000, cambio: null, commissione: 1, totale: 1001, tags: null, ...o,
});
const price = (p: number | null, date: string | null, symbol: string | null = null): PriceInfo => ({ price: p, price_date: date, symbol });
const prices = (entries: Record<string, PriceInfo>) => new Map(Object.entries(entries));

describe('posizioni ETF (F29)', () => {
  it('un acquisto: quantità, investito (= totale), prezzo medio; senza quotazione il valore è stimato e il P/L è nullo', () => {
    const [g] = buildGroups([op({})], prices({}), NOW);
    expect(g).toMatchObject({ isin: 'IE00B4L5Y983', titolo: 'ETF Uno', broker: 'DEGIRO', tags: '', quantity: 10, invested: 1001, commissions: 1, avgPrice: 100.1, operations: 1 });
    expect(g).toMatchObject({ priceStatus: 'estimated', price: null, priceDate: null, displayPrice: 100.1, value: 1001, pl: 0, plPct: 0 });
  });

  it('più acquisti si sommano', () => {
    const [g] = buildGroups([op({}), op({ data_operazione: '2026-02-10', prezzo: 110, quantita: 5, sub_totale: 550, commissione: 2, totale: 552 })], prices({}), NOW);
    expect(g).toMatchObject({ quantity: 15, invested: 1553, commissions: 3, operations: 2 });
    expect(g.avgPrice).toBeCloseTo(1553 / 15, 5);
  });

  it('una vendita riduce quantità e investito del suo totale (regola di etf.php)', () => {
    const [g] = buildGroups(
      [op({}), op({ operazione: 'VENDITA', data_operazione: '2026-03-01', prezzo: 120, quantita: 4, sub_totale: 480, commissione: 2, totale: 478 })],
      prices({}), NOW,
    );
    expect(g.quantity).toBe(6);
    expect(g.invested).toBe(523); // 1001 − 478
    expect(g.commissions).toBe(3); // le commissioni di acquisti e vendite si sommano
    expect(g.avgPrice).toBeCloseTo(523 / 6, 5);
  });

  it('raggruppa per ISIN + broker + tag: broker o tag diversi sono gruppi separati e condividono il prezzo dell\'ISIN', () => {
    const ops = [op({}), op({ broker: 'Directa' }), op({ tags: 'pensione' }), op({ isin: 'IE00BK5BQT80', titolo: 'Altro' })];
    const groups = buildGroups(ops, prices({ IE00B4L5Y983: price(105, '2026-11-12', 'SWDA.MI') }), NOW);
    expect(groups).toHaveLength(4);
    expect(groups.map((g) => g.key).sort()).toEqual([
      groupKey('IE00B4L5Y983', 'DEGIRO', ''), groupKey('IE00B4L5Y983', 'DEGIRO', 'pensione'), groupKey('IE00B4L5Y983', 'Directa', ''), groupKey('IE00BK5BQT80', 'DEGIRO', ''),
    ].sort());
    const same = groups.filter((g) => g.isin === 'IE00B4L5Y983');
    expect(same.every((g) => g.price === 105 && g.symbol === 'SWDA.MI')).toBe(true);
    expect(groups.find((g) => g.isin === 'IE00BK5BQT80')!.priceStatus).toBe('estimated');
  });

  it('con una quotazione: valore = quantità × prezzo, P/L e P/L % rispetto all\'investito', () => {
    const [g] = buildGroups([op({})], prices({ IE00B4L5Y983: price(120, '2026-11-12') }), NOW);
    expect(g).toMatchObject({ priceStatus: 'current', price: 120, priceDate: '2026-11-12', displayPrice: 120, value: 1200, pl: 199, plPct: 19.88 });
  });

  it('una quotazione di oltre 7 giorni è «vecchia»; esattamente 7 giorni no', () => {
    expect(OLD_PRICE_DAYS).toBe(7);
    expect(daysSince('2026-11-06', NOW)).toBe(7);
    expect(buildGroups([op({})], prices({ IE00B4L5Y983: price(100, '2026-11-06') }), NOW)[0].priceStatus).toBe('current');
    expect(buildGroups([op({})], prices({ IE00B4L5Y983: price(100, '2026-11-05') }), NOW)[0].priceStatus).toBe('old');
    expect(buildGroups([op({})], prices({ IE00B4L5Y983: price(100, '2026-10-01') }), NOW)[0]).toMatchObject({ priceStatus: 'old', value: 1000 }); // anche la vecchia vale per il valore
  });

  it('riga di prezzi senza prezzo o senza data (solo ticker): come se non ci fosse quotazione', () => {
    for (const info of [price(null, null, 'SWDA.MI'), price(100, null), price(null, '2026-11-12'), price(0, '2026-11-12')]) {
      const [g] = buildGroups([op({})], prices({ IE00B4L5Y983: info }), NOW);
      expect(g.priceStatus).toBe('estimated');
      expect(g.price).toBeNull();
      expect(g.displayPrice).toBe(100.1);
    }
    expect(buildGroups([op({})], prices({ IE00B4L5Y983: price(null, null, 'SWDA.MI') }), NOW)[0].symbol).toBe('SWDA.MI'); // il ticker resta
  });

  it('posizione chiusa (quantità 0) o negativa: nessun valore, P/L né prezzo medio', () => {
    const closed = buildGroups([op({}), op({ operazione: 'VENDITA', quantita: 10, sub_totale: 1100, prezzo: 110, commissione: 1, totale: 1099 })], prices({}), NOW)[0];
    expect(closed).toMatchObject({ quantity: 0, invested: -98, avgPrice: 0, value: null, pl: null, plPct: null, displayPrice: null });
    const sellOnly = buildGroups([op({ operazione: 'VENDITA', quantita: 3, totale: 300 })], prices({}), NOW)[0];
    expect(sellOnly).toMatchObject({ quantity: -3, value: null, pl: null });
  });

  it('P/L % assente se l\'investito non è positivo', () => {
    const [g] = buildGroups([op({}), op({ operazione: 'VENDITA', quantita: 5, totale: 2000, prezzo: 400, sub_totale: 2000 })], prices({ IE00B4L5Y983: price(100, '2026-11-12') }), NOW);
    expect(g.quantity).toBe(5);
    expect(g.invested).toBe(-999);
    expect(g.pl).toBe(1499);
    expect(g.plPct).toBeNull();
  });

  it('lo strumento è quello dell\'operazione più recente del gruppo', () => {
    const groups = buildGroups([op({ id: 50, data_operazione: '2026-05-01', titolo: 'Nome nuovo' }), op({ id: 40, data_operazione: '2026-01-01', titolo: 'Nome vecchio' })], prices({}), NOW);
    expect(groups[0].titolo).toBe('Nome nuovo');
  });

  it('quantità frazionarie e totali non accumulano errori di arrotondamento', () => {
    const ops = Array.from({ length: 10 }, () => op({ quantita: 0.1, prezzo: 10, sub_totale: 1, commissione: 0, totale: 1 }));
    const [g] = buildGroups(ops, prices({}), NOW);
    expect(g.quantity).toBe(1);
    expect(g.invested).toBe(10);
  });

  it('restituisce i gruppi in ordine di ISIN, broker e tag', () => {
    const groups = buildGroups([op({ isin: 'LU1900066033' }), op({ broker: 'Z' }), op({ broker: 'A' }), op({})], prices({}), NOW);
    expect(groups.map((g) => `${g.isin}/${g.broker}`)).toEqual(['IE00B4L5Y983/A', 'IE00B4L5Y983/DEGIRO', 'IE00B4L5Y983/Z', 'LU1900066033/DEGIRO']);
  });
});

describe('recap ETF (F29)', () => {
  it('conta gli ETF distinti con quantità positiva e somma quantità, investito e valore', () => {
    const groups = buildGroups(
      [
        op({}), op({ broker: 'Directa', quantita: 5, totale: 500, sub_totale: 500, prezzo: 100, commissione: 0 }), // stesso ISIN, due broker
        op({ isin: 'IE00BK5BQT80', titolo: 'Due', quantita: 2, prezzo: 50, sub_totale: 100, commissione: 0, totale: 100 }),
        op({ isin: 'LU1900066033', titolo: 'Chiuso' }), op({ isin: 'LU1900066033', titolo: 'Chiuso', operazione: 'VENDITA', quantita: 10 }),
      ],
      prices({ IE00B4L5Y983: price(110, '2026-11-12') }), NOW,
    );
    const recap = buildRecap(groups);
    expect(recap.count).toBe(2); // il chiuso non conta, e i due broker dello stesso ISIN sono un solo ETF
    expect(recap.quantity).toBe(17); // 10 + 5 + 2
    expect(recap.invested).toBe(1601); // 1001 + 500 + 100
    expect(recap.value).toBe(1750); // (10 + 5) × 110 + 2 × 50 (prezzo medio: nessuna quotazione)
  });

  it('senza posizioni: tutto a zero', () => {
    expect(buildRecap([])).toEqual({ count: 0, quantity: 0, invested: 0, value: 0 });
  });
});
