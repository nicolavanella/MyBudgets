import { describe, expect, it } from 'vitest';
import { NO_TAG_LABEL, cryptoPositionBars, cryptoSymbolDistribution, distributeByTag, positionBars, splitTags, tagDistribution } from '../src/shared/etfCharts';
import type { CryptoPosition, EtfPosition } from '../src/shared/types';

const pos = (p: Partial<EtfPosition>): EtfPosition => ({
  key: 'k', isin: 'IE00B4L5Y983', titolo: 'World', broker: 'DEGIRO', tags: '', quantity: 1, invested: 100, commissions: 0, avgPrice: 100,
  price: 120, priceDate: '2026-11-12', priceStatus: 'current', displayPrice: 120, symbol: null, value: 120, pl: 20, plPct: 20, operations: 1, ...p,
});

describe('grafici ETF (F33)', () => {
  it('splitTags: virgola o punto e virgola, senza vuoti e doppioni', () => {
    expect(splitTags(' Azioni, Globale ;azioni,, ')).toEqual(['Azioni', 'Globale']);
    expect(splitTags(null)).toEqual([]);
    expect(splitTags('')).toEqual([]);
  });

  describe('barre: investito e valore per posizione', () => {
    it('una coppia per posizione aperta; le chiuse non compaiono', () => {
      const bars = positionBars([pos({ titolo: 'World', invested: 1000, value: 1200 }), pos({ key: 'z', titolo: 'Chiusa', quantity: 0, value: null })]);
      expect(bars).toEqual([{ label: 'World', invested: 1000, value: 1200 }]);
    });

    it('lo stesso strumento in più posizioni si distingue con broker e tag', () => {
      const bars = positionBars([pos({ key: 'a', broker: 'DEGIRO', tags: 'Core' }), pos({ key: 'b', broker: 'Fineco', tags: '' })]);
      expect(bars.map((b) => b.label)).toEqual(['World (DEGIRO · Core)', 'World (Fineco)']);
    });

    it('senza posizioni non ci sono barre', () => {
      expect(positionBars([])).toEqual([]);
    });
  });

  describe('torta: distribuzione per tag', () => {
    it('un tag per posizione: il valore va tutto su quel tag, con le percentuali', () => {
      const s = tagDistribution([pos({ tags: 'Azioni', value: 750 }), pos({ key: 'b', tags: 'Obbligazioni', value: 250 })]);
      expect(s).toEqual([
        { tag: 'Azioni', value: 750, percent: 75 },
        { tag: 'Obbligazioni', value: 250, percent: 25 },
      ]);
    });

    it('più tag: il valore si divide in parti uguali e la somma resta il totale del portafoglio', () => {
      const s = tagDistribution([pos({ tags: 'Azioni, Globale', value: 600 }), pos({ key: 'b', tags: 'Azioni', value: 400 })]);
      expect(s).toEqual([
        { tag: 'Azioni', value: 700, percent: 70 },
        { tag: 'Globale', value: 300, percent: 30 },
      ]);
      expect(s.reduce((a, x) => a + x.value, 0)).toBe(1000);
    });

    it('senza tag finisce in «Senza tag»; tag uguali a meno di maiuscole si sommano', () => {
      const s = tagDistribution([pos({ tags: '', value: 100 }), pos({ key: 'b', tags: 'core', value: 100 }), pos({ key: 'c', tags: 'Core', value: 100 })]);
      expect(s).toEqual([
        { tag: 'core', value: 200, percent: 66.67 },
        { tag: NO_TAG_LABEL, value: 100, percent: 33.33 },
      ]);
    });

    it('ignora posizioni chiuse o senza valore; nessun dato = nessuna fetta', () => {
      expect(tagDistribution([pos({ quantity: 0, value: null }), pos({ value: null })])).toEqual([]);
      expect(tagDistribution([])).toEqual([]);
    });
  });
});


const cpos = (p: Partial<CryptoPosition>): CryptoPosition => ({
  key: 'k', symbol: 'BTC', name: 'Bitcoin', platform: 'Binance', tags: '', quantity: 1, invested: 100, fees: 0, avgPrice: 100, price: 150,
  priceDate: '2026-11-12', priceStatus: 'current', displayPrice: 150, ticker: null, value: 150, pl: 50, plPct: 50, operations: 1, ...p,
});

describe('grafici Crypto (F34)', () => {
  it('barre: una coppia per posizione aperta; stesso nome in più posizioni si distingue con piattaforma e tag', () => {
    expect(cryptoPositionBars([cpos({ invested: 1000, value: 1500 }), cpos({ key: 'z', name: 'Chiusa', quantity: 0, value: null })]))
      .toEqual([{ label: 'Bitcoin', invested: 1000, value: 1500 }]);
    expect(cryptoPositionBars([cpos({ key: 'a', platform: 'Binance' }), cpos({ key: 'b', platform: 'Ledger', tags: 'hodl' })]).map((b) => b.label))
      .toEqual(['Bitcoin (Binance)', 'Bitcoin (Ledger · hodl)']);
  });

  it('torta per crypto: più posizioni della stessa moneta si sommano; ordinate per valore; percentuali sul totale', () => {
    const s = cryptoSymbolDistribution([
      cpos({ key: 'a', symbol: 'BTC', value: 600 }), cpos({ key: 'b', symbol: 'BTC', platform: 'Ledger', value: 200 }),
      cpos({ key: 'c', symbol: 'ETH', value: 200 }), cpos({ key: 'd', symbol: 'DOGE', quantity: 0, value: null }),
    ]);
    expect(s).toEqual([{ tag: 'BTC', value: 800, percent: 80 }, { tag: 'ETH', value: 200, percent: 20 }]);
    expect(cryptoSymbolDistribution([])).toEqual([]);
  });

  it('torta per tag: stessa regola degli ETF (parti uguali tra più tag, «Senza tag»)', () => {
    expect(distributeByTag([cpos({ tags: 'Defi, Core', value: 300 }), cpos({ key: 'b', tags: '', value: 100 })])).toEqual([
      { tag: 'Core', value: 150, percent: 37.5 }, { tag: 'Defi', value: 150, percent: 37.5 }, { tag: NO_TAG_LABEL, value: 100, percent: 25 },
    ]);
  });
});
