import type {
  CryptoAsset, CryptoOperation, CryptoOperationInput, CryptoOverview, CryptoPriceFetchRow, CryptoPriceSaveInput, CsvExportResult, Period,
} from '../../shared/types';
import type { Database } from '../db/database';
import { validationError } from '../errors';
import { isValidIsoDate } from '../repositories/crudRepository';
import { periodRange } from '../repositories/period';
import { cryptoRowMatches, parseSearchTerms } from '../repositories/search';
import { stringifyCsv } from '../services/csv';
import { mapPool } from '../services/pool';
import { fetchYahooQuote, YAHOO_BASE_URL } from '../etf/yahoo';
import { buildGroups, buildRecap, QUANTITY_EPSILON, recapByYear, type CryptoPriceInfo } from './calc';
import { CryptoRepository, SYMBOL_RE } from './repository';

export interface CryptoServiceDeps {
  now?: () => Date;
  /** Sostituibile nei test: per default il `fetch` di Node/Electron. */
  fetchFn?: typeof fetch;
  /** Richieste a Yahoo in parallelo. */
  concurrency?: number;
  /** Indirizzo base del servizio prezzi: solo per i test (variabile MYBUDGETS_YAHOO_BASE); di default Yahoo Finance. */
  yahooBaseUrl?: string;
}

/** Valuta in cui l'app tiene i prezzi crypto: un ticker che quota in altra valuta viene rifiutato. */
export const CRYPTO_CURRENCY = 'EUR';

/** Ticker Yahoo proposto per un simbolo senza ticker salvato: `BTC` → `BTC-EUR`. */
export const defaultTicker = (symbol: string) => `${symbol}-${CRYPTO_CURRENCY}`;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round8 = (n: number) => Math.round((n + Number.EPSILON) * 100_000_000) / 100_000_000;

/** Sezione Crypto: panoramica filtrata, operazioni, prezzi da Yahoo Finance ed esportazione. */
export class CryptoService {
  private readonly repo: CryptoRepository;
  private readonly now: () => Date;
  private readonly fetchFn: typeof fetch;
  private readonly concurrency: number;
  private readonly yahooBaseUrl: string;

  constructor(private readonly db: Database, deps: CryptoServiceDeps = {}) {
    this.repo = new CryptoRepository(db);
    this.now = deps.now ?? (() => new Date());
    this.fetchFn = deps.fetchFn ?? ((...args) => fetch(...args));
    this.concurrency = deps.concurrency ?? 4;
    this.yahooBaseUrl = deps.yahooBaseUrl ?? process.env.MYBUDGETS_YAHOO_BASE ?? YAHOO_BASE_URL;
  }

  private priceMap(rows: Awaited<ReturnType<CryptoRepository['listPrices']>>): Map<string, CryptoPriceInfo> {
    return new Map(rows.map((p) => [p.symbol, { price: p.price, price_date: p.price_date, ticker: p.ticker }]));
  }

  /** Operazioni nel periodo e che corrispondono alla ricerca. */
  private filter(ops: CryptoOperation[], period?: Period, search?: string): CryptoOperation[] {
    const range = period ? periodRange(period) : null;
    const terms = parseSearchTerms(search);
    return ops.filter((o) => (!range || (o.date >= range.from && o.date < range.to)) && cryptoRowMatches(o, terms));
  }

  async overview(userId: number, period?: Period, search?: string): Promise<CryptoOverview> {
    const [all, priceRows] = await Promise.all([this.repo.list(userId), this.repo.listPrices()]);
    const prices = this.priceMap(priceRows);
    const operations = this.filter(all, period, search);
    const groups = buildGroups(operations, prices, this.now());
    const positions = groups.filter((g) => g.quantity > 0);

    // Suggerimenti per il form: crypto e piattaforme di TUTTE le operazioni (senza filtri), l'ultima operazione prevale.
    const assets = new Map<string, CryptoAsset>();
    for (const o of all) assets.set(o.symbol, { symbol: o.symbol, name: o.name, platform: o.platform, ticker: prices.get(o.symbol)?.ticker ?? null });
    return {
      recap: buildRecap(positions),
      positions,
      groups,
      operations: [...operations].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1)),
      assets: [...assets.values()].sort((a, b) => a.name.localeCompare(b.name)),
      platforms: [...new Set(all.map((o) => o.platform).filter(Boolean))].sort(),
    };
  }

  /** Contributo delle crypto al Recap annuale (vedi `recapByYear`), su tutte le operazioni dell'utente. */
  async recapByYear(userId: number): Promise<Map<number, { invested: number; profit: number }>> {
    const [all, priceRows] = await Promise.all([this.repo.list(userId), this.repo.listPrices()]);
    return recapByYear(all, this.priceMap(priceRows), this.now());
  }

  create = (userId: number, input: CryptoOperationInput) => this.repo.create(userId, input);
  update = (userId: number, id: number, input: CryptoOperationInput) => this.repo.update(userId, id, input);
  delete = (userId: number, id: number) => this.repo.delete(userId, id);

  /**
   * Recupera i prezzi (ANTEPRIMA: non salva) per le crypto che l'utente possiede (quantità netta > 0, su tutte le operazioni).
   * Ticker: quello indicato in `tickers` per questa richiesta, altrimenti `crypto_price.ticker`, altrimenti `SIMBOLO-EUR`.
   * Si accettano solo quotazioni in euro.
   */
  async fetchPrices(userId: number, tickers: Record<string, string> = {}): Promise<CryptoPriceFetchRow[]> {
    const [ops, priceRows] = await Promise.all([this.repo.list(userId), this.repo.listPrices()]);
    const prices = new Map(priceRows.map((p) => [p.symbol, p]));
    const held = new Map<string, { name: string; quantity: number }>();
    for (const o of ops) {
      const h = held.get(o.symbol) ?? { name: o.name, quantity: 0 };
      h.quantity += (o.operation === 'SELL' ? -1 : 1) * Number(o.quantity);
      h.name = o.name;
      held.set(o.symbol, h);
    }
    const symbols = [...held.entries()].filter(([, h]) => h.quantity > QUANTITY_EPSILON).sort((a, b) => a[1].name.localeCompare(b[1].name));

    return mapPool(symbols, this.concurrency, async ([symbol, h]): Promise<CryptoPriceFetchRow> => {
      const saved = prices.get(symbol);
      const override = typeof tickers[symbol] === 'string' ? tickers[symbol].trim() : '';
      const ticker = override || saved?.ticker || defaultTicker(symbol);
      const base = {
        symbol, name: h.name, ticker, savedPrice: saved?.price ?? null, savedDate: saved?.price_date ?? null,
        price: saved?.price ?? null, priceDate: saved?.price_date ?? null, currency: saved?.currency ?? null, exchange: saved?.exchange ?? null,
      };
      const result = await fetchYahooQuote(ticker, this.fetchFn, 15_000, this.yahooBaseUrl);
      if (!result.ok) return { ...base, ok: false, message: result.message };
      const q = result.quote;
      if (q.currency && q.currency.toUpperCase() !== CRYPTO_CURRENCY) {
        return { ...base, ok: false, message: `Il ticker quota in ${q.currency}: usa un ticker in euro (es. ${defaultTicker(symbol)})` };
      }
      return { ...base, price: q.price, priceDate: q.priceDate, currency: q.currency, exchange: q.exchange, ok: true, message: 'OK' };
    });
  }

  /** Salva prezzi e ticker in `crypto_price` (comune a tutti), solo per simboli presenti nelle operazioni dell'utente. */
  async savePrices(userId: number, rows: CryptoPriceSaveInput[]): Promise<number> {
    if (!Array.isArray(rows) || rows.length === 0) throw validationError('Nessun prezzo da salvare');
    const mine = new Set((await this.repo.list(userId)).map((o) => o.symbol));

    const clean = rows.map((r) => {
      const symbol = String(r.symbol ?? '').trim().toUpperCase();
      if (!SYMBOL_RE.test(symbol)) throw validationError(`Simbolo non valido: ${symbol || '(vuoto)'}`, 'symbol');
      if (!mine.has(symbol)) throw validationError(`Il simbolo ${symbol} non è presente nelle tue operazioni`, 'symbol');

      const tickerText = r.ticker === undefined || r.ticker === null ? undefined : String(r.ticker).trim();
      if (tickerText && tickerText.length > 50) throw validationError(`${symbol}: ticker troppo lungo (massimo 50 caratteri)`, 'ticker');
      const ticker = tickerText === undefined ? undefined : tickerText === '' ? null : tickerText;

      let price: number | null = null;
      let priceDate: string | null = null;
      const hasPrice = !(r.price === undefined || r.price === null || (typeof r.price === 'string' && r.price.trim() === ''));
      if (hasPrice) {
        price = typeof r.price === 'number' ? r.price : Number(String(r.price).trim().replace(',', '.'));
        if (!Number.isFinite(price) || price <= 0) throw validationError(`${symbol}: il prezzo deve essere un numero maggiore di zero`, 'price');
        price = round8(price);
        priceDate = String(r.priceDate ?? '').trim();
        if (!isValidIsoDate(priceDate)) throw validationError(`${symbol}: data della quotazione non valida (AAAA-MM-GG)`, 'priceDate');
      }
      const currency = r.currency ? String(r.currency).trim().toUpperCase().slice(0, 10) : undefined;
      const exchange = r.exchange ? String(r.exchange).trim().slice(0, 50) : undefined;
      return { symbol, ticker, price, priceDate, currency, exchange, hasPrice };
    });

    const toSave = clean.filter((r) => r.hasPrice || r.ticker !== undefined);
    await this.db.transaction(async (tx) => {
      for (const r of toSave) {
        await this.repo.upsertPrice(tx, { symbol: r.symbol, ticker: r.ticker, price: r.price, priceDate: r.priceDate, currency: r.currency, exchange: r.exchange }, this.now());
      }
    });
    return toSave.length;
  }

  /** CSV della vista scelta (operazioni oppure gruppi), con gli stessi filtri della pagina. */
  async exportCsv(userId: number, view: 'operations' | 'groups', period?: Period, search?: string): Promise<CsvExportResult> {
    if (view !== 'operations' && view !== 'groups') throw validationError('Vista non valida');
    const overview = await this.overview(userId, period, search);
    const stamp = this.now().toISOString().slice(0, 10);
    if (view === 'operations') {
      const head = ['id', 'date', 'operation', 'platform', 'name', 'symbol', 'price', 'quantity', 'subtotal', 'fee', 'total', 'tags'];
      const body = overview.operations.map((o) => [o.id, o.date, o.operation, o.platform, o.name, o.symbol, o.price, o.quantity, o.subtotal, o.fee, o.total, o.tags]);
      return { csv: stringifyCsv([head, ...body]), count: body.length, suggestedName: `crypto-operazioni-${stamp}.csv` };
    }
    const head = ['symbol', 'name', 'platform', 'tags', 'quantity', 'invested', 'fees', 'avg_price', 'price', 'price_date', 'price_status', 'value', 'pl', 'pl_percent', 'operations'];
    const body = overview.groups.map((g) => [g.symbol, g.name, g.platform, g.tags, g.quantity, g.invested, g.fees, g.avgPrice, g.displayPrice === null ? null : round2(g.displayPrice * 1e8) / 1e8, g.priceDate, g.priceStatus, g.value, g.pl, g.plPct, g.operations]);
    return { csv: stringifyCsv([head, ...body]), count: body.length, suggestedName: `crypto-raggruppati-${stamp}.csv` };
  }
}
