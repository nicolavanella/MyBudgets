import type {
  CsvExportResult, EtfInstrument, EtfOperation, EtfOperationInput, EtfOverview, EtfPriceFetchRow, EtfPriceSaveInput, Period,
} from '../../shared/types';
import type { Database } from '../db/database';
import { validationError } from '../errors';
import { isValidIsoDate } from '../repositories/crudRepository';
import { periodRange } from '../repositories/period';
import { etfRowMatches, parseSearchTerms } from '../repositories/search';
import { stringifyCsv } from '../services/csv';
import { buildGroups, buildRecap, type PriceInfo } from './calc';
import { KNOWN_TICKERS } from './knownTickers';
import { EtfRepository, ISIN_RE } from './repository';
import { fetchYahooQuote, YAHOO_BASE_URL } from './yahoo';

export interface EtfServiceDeps {
  now?: () => Date;
  /** Sostituibile nei test: per default il `fetch` di Node/Electron. */
  fetchFn?: typeof fetch;
  /** Richieste a Yahoo in parallelo. */
  concurrency?: number;
  /** Indirizzo base del servizio prezzi: solo per i test (variabile MYBUDGETS_YAHOO_BASE); di default Yahoo Finance. */
  yahooBaseUrl?: string;
}

/** Esegue `worker` su tutti gli elementi con al massimo `limit` esecuzioni contemporanee, mantenendo l'ordine. */
async function mapPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await worker(items[i]);
      }
    }),
  );
  return out;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Sezione ETF: panoramica filtrata, operazioni, prezzi da Yahoo Finance ed esportazione. */
export class EtfService {
  private readonly repo: EtfRepository;
  private readonly now: () => Date;
  private readonly fetchFn: typeof fetch;
  private readonly concurrency: number;
  private readonly yahooBaseUrl: string;

  constructor(private readonly db: Database, deps: EtfServiceDeps = {}) {
    this.repo = new EtfRepository(db);
    this.now = deps.now ?? (() => new Date());
    this.fetchFn = deps.fetchFn ?? ((...args) => fetch(...args));
    this.concurrency = deps.concurrency ?? 4;
    this.yahooBaseUrl = deps.yahooBaseUrl ?? process.env.MYBUDGETS_YAHOO_BASE ?? YAHOO_BASE_URL;
  }

  private priceMap(rows: Awaited<ReturnType<EtfRepository['listPrices']>>): Map<string, PriceInfo> {
    return new Map(rows.map((p) => [p.isin, { price: p.price, price_date: p.price_date, symbol: p.symbol }]));
  }

  /** Operazioni nel periodo e che corrispondono alla ricerca. */
  private filter(ops: EtfOperation[], period?: Period, search?: string): EtfOperation[] {
    const range = period ? periodRange(period) : null;
    const terms = parseSearchTerms(search);
    return ops.filter(
      (o) => (!range || (o.data_operazione >= range.from && o.data_operazione < range.to)) && etfRowMatches(o, terms),
    );
  }

  async overview(userId: number, period?: Period, search?: string): Promise<EtfOverview> {
    const [all, priceRows] = await Promise.all([this.repo.list(userId), this.repo.listPrices()]);
    const prices = this.priceMap(priceRows);
    const operations = this.filter(all, period, search);
    const groups = buildGroups(operations, prices, this.now());
    const positions = groups.filter((g) => g.quantity > 0);

    // Suggerimenti per il form: strumenti e broker di TUTTE le operazioni (senza filtri), l'ultima operazione prevale.
    const instruments = new Map<string, EtfInstrument>();
    for (const o of all) instruments.set(o.isin, { isin: o.isin, titolo: o.titolo, broker: o.broker, symbol: prices.get(o.isin)?.symbol ?? null });
    return {
      recap: buildRecap(positions),
      positions,
      groups,
      operations: [...operations].sort((a, b) => (a.data_operazione === b.data_operazione ? b.id - a.id : a.data_operazione < b.data_operazione ? 1 : -1)),
      instruments: [...instruments.values()].sort((a, b) => a.titolo.localeCompare(b.titolo)),
      brokers: [...new Set(all.map((o) => o.broker))].sort(),
    };
  }

  create = (userId: number, input: EtfOperationInput) => this.repo.create(userId, input);
  update = (userId: number, id: number, input: EtfOperationInput) => this.repo.update(userId, id, input);
  delete = (userId: number, id: number) => this.repo.delete(userId, id);

  /**
   * Recupera i prezzi (ANTEPRIMA: non salva) per gli ETF che l'utente possiede (quantità netta > 0, su tutte le operazioni).
   * Ticker: quello indicato in `symbols` per questa richiesta, altrimenti `etf_price.symbol`, altrimenti il suggerimento noto.
   */
  async fetchPrices(userId: number, symbols: Record<string, string> = {}): Promise<EtfPriceFetchRow[]> {
    const [ops, priceRows] = await Promise.all([this.repo.list(userId), this.repo.listPrices()]);
    const prices = new Map(priceRows.map((p) => [p.isin, p]));
    const held = new Map<string, { titolo: string; quantity: number }>();
    for (const o of ops) {
      const h = held.get(o.isin) ?? { titolo: o.titolo, quantity: 0 };
      h.quantity += (o.operazione === 'VENDITA' ? -1 : 1) * Number(o.quantita);
      h.titolo = o.titolo;
      held.set(o.isin, h);
    }
    const isins = [...held.entries()].filter(([, h]) => h.quantity > 0.0000005).sort((a, b) => a[1].titolo.localeCompare(b[1].titolo));

    return mapPool(isins, this.concurrency, async ([isin, h]): Promise<EtfPriceFetchRow> => {
      const saved = prices.get(isin);
      const override = typeof symbols[isin] === 'string' ? symbols[isin].trim() : '';
      const symbol = override || saved?.symbol || KNOWN_TICKERS[isin] || null;
      const base = {
        isin, titolo: h.titolo, symbol, savedPrice: saved?.price ?? null, savedDate: saved?.price_date ?? null,
        price: saved?.price ?? null, priceDate: saved?.price_date ?? null, currency: saved?.currency ?? null, exchange: saved?.exchange ?? null,
      };
      if (!symbol) return { ...base, ok: false, message: 'Ticker non configurato: inseriscilo per recuperare il prezzo' };
      const result = await fetchYahooQuote(symbol, this.fetchFn, 15_000, this.yahooBaseUrl);
      if (!result.ok) return { ...base, ok: false, message: result.message };
      const q = result.quote;
      return { ...base, price: q.price, priceDate: q.priceDate, currency: q.currency, exchange: q.exchange, ok: true, message: 'OK' };
    });
  }

  /** Salva prezzi e ticker in `etf_price` (comune a tutti), solo per ISIN presenti nelle operazioni dell'utente. */
  async savePrices(userId: number, rows: EtfPriceSaveInput[]): Promise<number> {
    if (!Array.isArray(rows) || rows.length === 0) throw validationError('Nessun prezzo da salvare');
    const mine = new Set((await this.repo.list(userId)).map((o) => o.isin));

    const clean = rows.map((r) => {
      const isin = String(r.isin ?? '').trim().toUpperCase();
      if (!ISIN_RE.test(isin)) throw validationError(`ISIN non valido: ${isin || '(vuoto)'}`, 'isin');
      if (!mine.has(isin)) throw validationError(`L'ISIN ${isin} non è presente nelle tue operazioni`, 'isin');

      const symbolText = r.symbol === undefined || r.symbol === null ? undefined : String(r.symbol).trim();
      if (symbolText && symbolText.length > 50) throw validationError(`${isin}: ticker troppo lungo (massimo 50 caratteri)`, 'symbol');
      const symbol = symbolText === undefined ? undefined : symbolText === '' ? null : symbolText;

      let price: number | null = null;
      let priceDate: string | null = null;
      const hasPrice = !(r.price === undefined || r.price === null || (typeof r.price === 'string' && r.price.trim() === ''));
      if (hasPrice) {
        price = typeof r.price === 'number' ? r.price : Number(String(r.price).trim().replace(',', '.'));
        if (!Number.isFinite(price) || price <= 0) throw validationError(`${isin}: il prezzo deve essere un numero maggiore di zero`, 'price');
        price = Math.round((price + Number.EPSILON) * 10_000) / 10_000;
        priceDate = String(r.priceDate ?? '').trim();
        if (!isValidIsoDate(priceDate)) throw validationError(`${isin}: data della quotazione non valida (AAAA-MM-GG)`, 'priceDate');
      }
      const currency = r.currency ? String(r.currency).trim().toUpperCase().slice(0, 10) : undefined;
      const exchange = r.exchange ? String(r.exchange).trim().slice(0, 50) : undefined;
      return { isin, symbol, price, priceDate, currency, exchange, hasPrice };
    });

    const toSave = clean.filter((r) => r.hasPrice || r.symbol !== undefined);
    await this.db.transaction(async (tx) => {
      for (const r of toSave) {
        await this.repo.upsertPrice(tx, { isin: r.isin, symbol: r.symbol, price: r.price, priceDate: r.priceDate, currency: r.currency, exchange: r.exchange }, this.now());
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
      const head = ['id', 'data_operazione', 'operazione', 'broker', 'titolo', 'isin', 'prezzo', 'quantita', 'sub_totale', 'cambio', 'commissione', 'totale', 'tags'];
      const body = overview.operations.map((o) => [o.id, o.data_operazione, o.operazione, o.broker, o.titolo, o.isin, o.prezzo, o.quantita, o.sub_totale, o.cambio, o.commissione, o.totale, o.tags]);
      return { csv: stringifyCsv([head, ...body]), count: body.length, suggestedName: `etf-operazioni-${stamp}.csv` };
    }
    const head = ['isin', 'titolo', 'broker', 'tags', 'quantita', 'investito', 'commissioni', 'prezzo_medio', 'prezzo', 'data_prezzo', 'stato_prezzo', 'valore', 'pl', 'pl_percentuale', 'operazioni'];
    const body = overview.groups.map((g) => [g.isin, g.titolo, g.broker, g.tags, g.quantity, g.invested, g.commissions, g.avgPrice, g.displayPrice === null ? null : round2(g.displayPrice * 10_000) / 10_000, g.priceDate, g.priceStatus, g.value, g.pl, g.plPct, g.operations]);
    return { csv: stringifyCsv([head, ...body]), count: body.length, suggestedName: `etf-raggruppati-${stamp}.csv` };
  }
}
