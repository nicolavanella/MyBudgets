import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../src/main/api';
import { runMigrations } from '../src/main/db/migrate';
import { IMPORT_TABLES, SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { buildGroups, buildRecap, round8 } from '../src/main/crypto/calc';
import { parseCryptoOperation } from '../src/main/crypto/repository';
import { CryptoService } from '../src/main/crypto/service';
import { parseCsv } from '../src/main/services/csv';
import { exportDatabaseCsv, importDatabaseCsv } from '../src/main/services/dbCsv';
import { importFromDatabase } from '../src/main/services/mysqlImporter';
import { FixedUserContext } from '../src/main/userContext';
import type { CryptoOperation, CryptoOperationInput, Period } from '../src/shared/types';
import { createFixture, type Fixture } from './helpers';

const NOW = new Date('2026-11-13T12:00:00Z');
const ALL: Period = { filter: 'all', month: 1, year: 2026 };

const base = (patch: Partial<CryptoOperationInput> = {}): CryptoOperationInput => ({
  date: '2026-01-10', operation: 'BUY', platform: 'Binance', name: 'Bitcoin', symbol: 'btc', price: 40000, quantity: 0.5, fee: 10, ...patch,
});
const op = (patch: Partial<CryptoOperation>): CryptoOperation => ({
  id: 1, userID: 3, date: '2026-01-10', operation: 'BUY', platform: 'Binance', name: 'Bitcoin', symbol: 'BTC', price: 100, quantity: 1, subtotal: 100, fee: 0, total: 100, tags: null, ...patch,
});

describe('validazione e calcolo di una operazione crypto (F34)', () => {
  it('acquisto: subtotale = prezzo × quantità, totale = subtotale + commissione; il simbolo va in maiuscolo', () => {
    expect(parseCryptoOperation(base())).toMatchObject({ symbol: 'BTC', subtotal: 20000, fee: 10, total: 20010, operation: 'BUY', platform: 'Binance' });
  });

  it('vendita: totale = subtotale − commissione (netto incassato)', () => {
    expect(parseCryptoOperation(base({ operation: 'SELL' }))).toMatchObject({ subtotal: 20000, total: 19990 });
  });

  it('prezzo e quantità ammettono 8 decimali; accetta anche la virgola', () => {
    const c = parseCryptoOperation(base({ symbol: 'SHIB', price: '0,00001234', quantity: '1234567,12345678', fee: 0 }));
    expect(c.price).toBe(0.00001234);
    expect(c.quantity).toBe(1234567.12345678);
    expect(c.subtotal).toBe(15.23);
  });

  it('piattaforma facoltativa e tag vuoti diventano null', () => {
    expect(parseCryptoOperation(base({ platform: '  ', tags: ' ' }))).toMatchObject({ platform: '', tags: null });
  });

  it.each([
    [{ date: '2026-02-30' }, /data non valida/],
    [{ operation: 'ACQUISTO' }, /Acquisto o Vendita/],
    [{ name: ' ' }, /Nome è obbligatorio/],
    [{ symbol: '' }, /Simbolo è obbligatorio/],
    [{ symbol: 'B T C' }, /Simbolo non valido/],
    [{ price: 0 }, /Prezzo/],
    [{ quantity: -1 }, /Quantità/],
    [{ quantity: 'abc' }, /numero non valido/],
    [{ fee: -1 }, /non può essere negativa/],
    [{ operation: 'SELL', price: 1, quantity: 1, fee: 5 }, /supera l'importo/],
  ] as [Partial<CryptoOperationInput>, RegExp][])('rifiuta dati non validi %#', (patch, message) => {
    expect(() => parseCryptoOperation(base(patch))).toThrow(message);
  });
});

describe('posizioni e recap crypto', () => {
  it('acquisti e vendite: quantità e investito si compensano; il valore usa la quotazione', () => {
    const ops = [
      op({ id: 1, quantity: 2, total: 200 }),
      op({ id: 2, date: '2026-02-01', operation: 'SELL', quantity: 0.5, total: 80 }),
    ];
    const prices = new Map([['BTC', { price: 150, price_date: '2026-11-12', ticker: 'BTC-EUR' }]]);
    const [p] = buildGroups(ops, prices, NOW);
    expect(p).toMatchObject({ quantity: 1.5, invested: 120, avgPrice: 80, displayPrice: 150, value: 225, pl: 105, priceStatus: 'current', ticker: 'BTC-EUR', operations: 2 });
    expect(p.plPct).toBe(87.5);
    expect(buildRecap([p])).toEqual({ count: 1, invested: 120, value: 225, pl: 105 });
  });

  it('senza quotazione il valore è stimato dal prezzo medio; con quotazione vecchia è segnalata', () => {
    const [est] = buildGroups([op({ quantity: 2, total: 200 })], new Map(), NOW);
    expect(est).toMatchObject({ priceStatus: 'estimated', displayPrice: 100, value: 200, pl: 0 });
    const [old] = buildGroups([op({ quantity: 2, total: 200 })], new Map([['BTC', { price: 90, price_date: '2026-10-01', ticker: null }]]), NOW);
    expect(old).toMatchObject({ priceStatus: 'old', value: 180, pl: -20 });
  });

  it('i residui di arrotondamento non lasciano posizioni aperte (8 decimali)', () => {
    const ops = [op({ id: 1, quantity: 0.1, total: 10 }), op({ id: 2, quantity: 0.2, total: 20 }), op({ id: 3, operation: 'SELL', quantity: 0.3, total: 30 })];
    const [p] = buildGroups(ops, new Map(), NOW);
    expect(p.quantity).toBe(0);
    expect(p.value).toBeNull();
    expect(buildRecap([p]).count).toBe(0);
  });

  it('gruppi separati per piattaforma e tag; round8 conserva i satoshi', () => {
    const groups = buildGroups([op({ id: 1 }), op({ id: 2, platform: 'Ledger' }), op({ id: 3, tags: 'hodl' })], new Map(), NOW);
    expect(groups).toHaveLength(3);
    expect(round8(0.000000019)).toBe(0.00000002);
    expect(round8(0.1 + 0.2)).toBe(0.3);
  });
});

// ── servizio con Yahoo simulato ──
const chart = (price: number, currency = 'EUR', date = '2026-11-12') => ({
  chart: { error: null, result: [{ meta: { regularMarketPrice: price, currency, fullExchangeName: 'CCC', gmtoffset: 0 }, timestamp: [Date.parse(`${date}T08:00:00Z`) / 1000], indicators: { quote: [{ close: [price] }] } }] },
});
const fakeFetch = (routes: Record<string, () => Response>) =>
  vi.fn(async (url: string) => {
    const ticker = decodeURIComponent(/chart\/([^?]+)/.exec(String(url))![1]);
    const route = routes[ticker];
    return route ? route() : new Response('{}', { status: 404 });
  });
const ok = (price: number, currency?: string) => () => new Response(JSON.stringify(chart(price, currency)), { status: 200 });

let f: Fixture;
let svc: CryptoService;
let fetchFn: ReturnType<typeof fakeFetch>;
const setup = (routes: Record<string, () => Response> = {}) => {
  fetchFn = fakeFetch(routes);
  svc = new CryptoService(f.db, { now: () => NOW, fetchFn: fetchFn as unknown as typeof fetch });
};
beforeEach(async () => { f = await createFixture(); setup(); });

describe('operazioni crypto per utente', () => {
  it('l\'operazione appartiene a chi la crea; ogni utente vede solo le proprie e non può toccare quelle altrui', async () => {
    const mine = await svc.create(f.userId, { ...base(), userID: 4 } as CryptoOperationInput);
    expect(mine.userID).toBe(f.userId);
    const theirs = await svc.create(f.otherUserId, base({ name: 'Altrui' }));
    expect((await svc.overview(f.userId, ALL)).operations.map((o) => o.id)).toEqual([mine.id]);
    await expect(svc.update(f.userId, theirs.id, base())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.delete(f.userId, theirs.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await svc.overview(f.otherUserId, ALL)).operations).toHaveLength(1);
  });

  it('modifica ed eliminazione ricalcolano i totali', async () => {
    const c = await svc.create(f.userId, base());
    const u = await svc.update(f.userId, c.id, base({ quantity: 1, fee: 0 }));
    expect(u).toMatchObject({ subtotal: 40000, total: 40000 });
    await svc.delete(f.userId, c.id);
    expect((await svc.overview(f.userId, ALL)).operations).toEqual([]);
  });

  it('panoramica: filtro periodo e ricerca (nome, simbolo, piattaforma, tag, tipo, data)', async () => {
    await svc.create(f.userId, base({ date: '2025-05-01' }));
    await svc.create(f.userId, base({ date: '2026-03-01', name: 'Ethereum', symbol: 'ETH', platform: 'Kraken', tags: 'Defi', operation: 'SELL', price: 2000, quantity: 1, fee: 1 }));
    const y2026: Period = { filter: 'year', month: 1, year: 2026 };
    expect((await svc.overview(f.userId, y2026)).operations.map((o) => o.symbol)).toEqual(['ETH']);
    for (const term of ['ethereum', 'ETH', 'kraken', 'defi', 'vendita', 'sell', '03/2026']) {
      expect((await svc.overview(f.userId, ALL, term)).operations.map((o) => o.symbol), term).toEqual(['ETH']);
    }
    expect((await svc.overview(f.userId, ALL, 'btc acquisto')).operations).toHaveLength(1);
    const o = await svc.overview(f.userId, ALL);
    expect(o.assets.map((a) => a.symbol)).toEqual(['BTC', 'ETH'].sort((a, b) => (a === 'BTC' ? 'Bitcoin' : 'Ethereum').localeCompare(b === 'BTC' ? 'Bitcoin' : 'Ethereum')));
    expect(o.platforms).toEqual(['Binance', 'Kraken']);
  });
});

describe('prezzi crypto da Yahoo Finance', () => {
  it('propone SIMBOLO-EUR, recupera solo le crypto possedute e non salva finché non si conferma', async () => {
    await svc.create(f.userId, base());
    await svc.create(f.userId, base({ symbol: 'ETH', name: 'Ethereum', quantity: 1 }));
    await svc.create(f.userId, base({ symbol: 'ETH', name: 'Ethereum', operation: 'SELL', quantity: 1, fee: 0 })); // chiusa
    setup({ 'BTC-EUR': ok(41234.5) });
    const rows = await svc.fetchPrices(f.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ symbol: 'BTC', ticker: 'BTC-EUR', price: 41234.5, priceDate: '2026-11-12', ok: true });
    expect(await f.db.query('SELECT * FROM crypto_price')).toEqual([]);
  });

  it('salvando, il prezzo entra nelle posizioni e vale per tutti gli utenti', async () => {
    await svc.create(f.userId, base({ quantity: 1, fee: 0 }));
    await svc.create(f.otherUserId, base({ quantity: 2, fee: 0 }));
    expect(await svc.savePrices(f.userId, [{ symbol: 'btc', ticker: 'BTC-EUR', price: '45000,5', priceDate: '2026-11-12', currency: 'EUR' }])).toBe(1);
    expect((await svc.overview(f.userId, ALL)).positions[0]).toMatchObject({ displayPrice: 45000.5, value: 45000.5, ticker: 'BTC-EUR', priceStatus: 'current' });
    expect((await svc.overview(f.otherUserId, ALL)).positions[0]).toMatchObject({ displayPrice: 45000.5, value: 90001 });
  });

  it('un ticker che quota in un\'altra valuta è rifiutato, un errore di rete è segnalato', async () => {
    await svc.create(f.userId, base());
    setup({ 'BTC-EUR': ok(45000, 'USD') });
    expect((await svc.fetchPrices(f.userId))[0]).toMatchObject({ ok: false, message: expect.stringContaining('USD') });
    setup({});
    expect((await svc.fetchPrices(f.userId))[0].ok).toBe(false);
  });

  it('il ticker indicato per la richiesta ha la precedenza; salvare solo il ticker non cancella il prezzo', async () => {
    await svc.create(f.userId, base());
    await svc.savePrices(f.userId, [{ symbol: 'BTC', price: 100, priceDate: '2026-11-01' }]);
    setup({ 'XBT-EUR': ok(42000) });
    expect((await svc.fetchPrices(f.userId, { BTC: 'XBT-EUR' }))[0]).toMatchObject({ ticker: 'XBT-EUR', price: 42000, ok: true, savedPrice: 100 });
    await svc.savePrices(f.userId, [{ symbol: 'BTC', ticker: 'XBT-EUR' }]);
    expect(await f.db.queryOne('SELECT price, ticker FROM crypto_price')).toEqual({ price: 100, ticker: 'XBT-EUR' });
  });

  it('validazione del salvataggio', async () => {
    await svc.create(f.userId, base());
    await expect(svc.savePrices(f.userId, [])).rejects.toThrow(/Nessun prezzo/);
    await expect(svc.savePrices(f.userId, [{ symbol: 'DOGE', price: 1, priceDate: '2026-11-01' }])).rejects.toThrow(/non è presente/);
    await expect(svc.savePrices(f.userId, [{ symbol: 'BTC', price: -1, priceDate: '2026-11-01' }])).rejects.toThrow(/maggiore di zero/);
    await expect(svc.savePrices(f.userId, [{ symbol: 'BTC', price: 1, priceDate: 'ieri' }])).rejects.toThrow(/data della quotazione/);
  });
});

describe('esportazione CSV crypto', () => {
  it('operazioni e gruppi, con i filtri della pagina', async () => {
    await svc.create(f.userId, base());
    await svc.create(f.userId, base({ symbol: 'ETH', name: 'Ethereum' }));
    const ops = await svc.exportCsv(f.userId, 'operations', ALL, 'eth');
    const [head, ...rows] = parseCsv(ops.csv);
    expect(head).toEqual(['id', 'date', 'operation', 'platform', 'name', 'symbol', 'price', 'quantity', 'subtotal', 'fee', 'total', 'tags']);
    expect(rows).toHaveLength(1);
    expect(ops.suggestedName).toBe('crypto-operazioni-2026-11-13.csv');
    const groups = await svc.exportCsv(f.userId, 'groups', ALL);
    expect(groups.count).toBe(2);
    await expect(svc.exportCsv(f.userId, 'x' as never)).rejects.toThrow(/Vista non valida/);
  });
});

describe('database: tabelle crypto in esportazione e importazione', () => {
  it('round-trip CSV: operazioni, prezzi e conti predefiniti si conservano', async () => {
    await svc.create(f.userId, base());
    await svc.savePrices(f.userId, [{ symbol: 'BTC', ticker: 'BTC-EUR', price: 1, priceDate: '2026-11-01' }]);
    await f.db.execute('UPDATE account SET isDefaultExpense = 1 WHERE id = ?', [f.accountA]);
    const all = IMPORT_TABLES.map((t) => t.table);
    expect(all).toEqual(expect.arrayContaining(['crypto', 'crypto_price']));
    const { files } = await exportDatabaseCsv(f.db, all);
    const target = SqliteDatabase.open(':memory:');
    await runMigrations(target, SQLITE_MIGRATIONS);
    await importDatabaseCsv(target, files, all, { defaultUserId: 3 });
    expect(await target.query('SELECT userID, symbol, quantity, total FROM crypto')).toEqual([{ userID: 3, symbol: 'BTC', quantity: 0.5, total: 20010 }]);
    expect(await target.query('SELECT symbol, ticker FROM crypto_price')).toEqual([{ symbol: 'BTC', ticker: 'BTC-EUR' }]);
    expect(await target.queryOne('SELECT isDefaultExpense FROM account WHERE id = ?', [f.accountA])).toEqual({ isDefaultExpense: 1 });
  });

  it('un CSV dei conti di una versione precedente (senza le colonne predefinito) si importa senza predefiniti', async () => {
    const { files } = await exportDatabaseCsv(f.db, ['account']);
    const old = files.map((file) => {
      if (file.name !== 'account.csv') return file;
      const rows = parseCsv(file.content);
      const keep = rows[0].map((h, i) => (h === 'isDefaultIncome' || h === 'isDefaultExpense' ? -1 : i)).filter((i) => i >= 0);
      const csv = rows.map((r) => keep.map((i) => (/[",\n]/.test(r[i] ?? '') ? `"${(r[i] ?? '').replace(/"/g, '""')}"` : r[i] ?? '')).join(',')).join('\r\n');
      return { ...file, content: csv };
    });
    const target = SqliteDatabase.open(':memory:');
    await runMigrations(target, SQLITE_MIGRATIONS);
    for (const id of [3, 4]) await target.execute('INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (?,?,?,?,?,?)', [id, `u${id}`, 'n', `u${id}@t.it`, 'x', 'user']);
    expect(old[0].content).not.toContain('isDefault');
    await importDatabaseCsv(target, old, ['account'], { defaultUserId: 3 });
    const rows = await target.query<{ isDefaultIncome: number; isDefaultExpense: number }>('SELECT isDefaultIncome, isDefaultExpense FROM account');
    expect(rows).toHaveLength(3);
    expect(rows.every((a) => a.isDefaultIncome === 0 && a.isDefaultExpense === 0)).toBe(true);
  });

  it('importazione da MySQL (sorgente senza colonne predefinito né tabelle crypto) funziona', async () => {
    const target = SqliteDatabase.open(':memory:');
    await runMigrations(target, SQLITE_MIGRATIONS);
    const source = { query: async (sql: string) => {
      const t = /FROM `(\w+)`/.exec(sql)![1];
      if (t === 'user') return [{ id: 3, username: 'm', fullname: 'm', email: 'm@t.it', password: 'x', role: 'user' }];
      if (t === 'account') return [{ id: 1, userID: 3, name: 'C', currency: 'EUR', start_amount: 0 }];
      if (t === 'currency') return [{ code: 'EUR', name: 'Euro', symbol: '€' }];
      return [];
    } } as never;
    await importFromDatabase(source, target, { defaultUserId: 3 });
    expect(await target.queryOne('SELECT isDefaultIncome, isDefaultExpense FROM account')).toEqual({ isDefaultIncome: 0, isDefaultExpense: 0 });
  });

  it('eliminare un utente elimina anche le sue operazioni crypto; sostituire gli utenti senza crypto è rifiutato', async () => {
    await svc.create(f.userId, base());
    const users = (await exportDatabaseCsv(f.db, ['user'])).files;
    await expect(importDatabaseCsv(f.db, users, ['user'])).rejects.toThrow(/crypto/);
  });
});

describe('API Crypto', () => {
  it('le chiamate passano per l\'utente connesso', async () => {
    const api = createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:', now: () => NOW });
    const c = await api.createCryptoOperation(base());
    expect((await api.getCryptoOverview(ALL)).recap).toMatchObject({ count: 1, invested: 20010 });
    await api.updateCryptoOperation(c.id, base({ quantity: 1 }));
    expect((await api.exportCryptoCsv('operations', ALL)).count).toBe(1);
    await api.deleteCryptoOperation(c.id);
    expect((await api.getCryptoOverview()).operations).toEqual([]);
    await expect(api.getCryptoOverview({ filter: 'x' } as never)).rejects.toThrow(/Periodo non valido/);
  });
});
