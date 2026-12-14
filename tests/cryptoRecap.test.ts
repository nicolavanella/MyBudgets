import { beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { recapByYear } from '../src/main/crypto/calc';
import { FixedUserContext } from '../src/main/userContext';
import type { CryptoOperation } from '../src/shared/types';
import { createFixture, type Fixture } from './helpers';

const NOW = new Date('2026-11-13T12:00:00Z');
const op = (patch: Partial<CryptoOperation>): CryptoOperation => ({
  id: 1, userID: 3, date: '2025-03-01', operation: 'BUY', platform: 'Binance', name: 'Bitcoin', symbol: 'BTC', price: 100, quantity: 1, subtotal: 100, fee: 0, total: 100, tags: null, ...patch,
});

describe('contributo delle crypto al Recap (F36)', () => {
  it('investito netto per anno dell\'operazione: acquisti − vendite', () => {
    const r = recapByYear([
      op({ id: 1, date: '2025-03-01', quantity: 2, total: 200 }),
      op({ id: 2, date: '2026-02-01', operation: 'SELL', quantity: 0.5, total: 80 }),
      op({ id: 3, date: '2026-05-01', symbol: 'ETH', name: 'Ethereum', quantity: 1, total: 50 }),
    ], new Map(), NOW);
    expect(r.get(2025)).toMatchObject({ invested: 200 });
    expect(r.get(2026)).toMatchObject({ invested: -30 }); // 50 − 80
  });

  it('il profitto delle posizioni aperte va all\'anno della prima operazione del gruppo', () => {
    const prices = new Map([['BTC', { price: 150, price_date: '2026-11-12', ticker: null }]]);
    const r = recapByYear([
      op({ id: 1, date: '2025-03-01', quantity: 1, total: 100 }),
      op({ id: 2, date: '2026-02-01', quantity: 1, total: 120 }), // stesso gruppo: il profitto resta al 2025
    ], prices, NOW);
    expect(r.get(2025)).toEqual({ invested: 100, profit: 80 }); // valore 2×150 − investito 220
    expect(r.get(2026)).toEqual({ invested: 120, profit: 0 });
  });

  it('una posizione chiusa non genera profitto (conta solo l\'investito netto); senza quotazione il P/L è 0', () => {
    const closed = recapByYear([op({ id: 1, quantity: 1, total: 100 }), op({ id: 2, date: '2025-06-01', operation: 'SELL', quantity: 1, total: 130 })], new Map(), NOW);
    expect(closed.get(2025)).toEqual({ invested: -30, profit: 0 });
    const noPrice = recapByYear([op({ quantity: 2, total: 200 })], new Map(), NOW);
    expect(noPrice.get(2025)).toEqual({ invested: 200, profit: 0 });
  });

  it('nessuna operazione = nessun contributo', () => {
    expect(recapByYear([], new Map(), NOW).size).toBe(0);
  });
});

describe('Recap e Patrimonio con le crypto (API)', () => {
  let f: Fixture;
  beforeEach(async () => { f = await createFixture(); });

  it('colonne Crypto e Crypto %, profitti e patrimonio comprendono le crypto; compare anche un anno con sole crypto', async () => {
    const api = createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:', now: () => NOW });
    await f.db.execute("INSERT INTO `income` (`userID`,`categoryID`,`accountID`,`name`,`date`,`amount`,`currency`) VALUES (?,?,?,?,?,?,?)", [f.userId, f.catSalary, f.accountA, 'Stip', '2025-02-01', 1000, 'EUR']);
    await api.createCryptoOperation({ date: '2025-03-01', operation: 'BUY', platform: 'Binance', name: 'Bitcoin', symbol: 'BTC', price: 100, quantity: 2, fee: 0 });
    await api.createCryptoOperation({ date: '2024-01-01', operation: 'BUY', platform: 'Binance', name: 'Ether', symbol: 'ETH', price: 10, quantity: 5, fee: 0 });
    await api.saveCryptoPrices([{ symbol: 'BTC', price: 150, priceDate: '2026-11-12' }]);

    const recap = await api.getRecap();
    expect(recap.map((r) => r.year)).toEqual([2024, 2025]);
    const y2024 = recap[0];
    expect(y2024).toMatchObject({ totalCrypto: 50, totalProfit: 0, totalWealth: 50, cryptoPct: 0 });
    const y2025 = recap[1];
    expect(y2025).toMatchObject({ totalCrypto: 200, totalProfit: 100, totalWealth: 300, cryptoPct: 20 }); // 2×150 − 200
  });

  it('senza crypto il Recap è come prima (totalCrypto 0)', async () => {
    const api = createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:', now: () => NOW });
    await f.db.execute("INSERT INTO `income` (`userID`,`categoryID`,`accountID`,`name`,`date`,`amount`,`currency`) VALUES (?,?,?,?,?,?,?)", [f.userId, f.catSalary, f.accountA, 'Stip', '2025-02-01', 1000, 'EUR']);
    expect((await api.getRecap())[0]).toMatchObject({ totalCrypto: 0, cryptoPct: 0, totalWealth: 0 });
  });
});
