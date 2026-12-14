import { describe, expect, it, vi } from 'vitest';
import { fetchYahooQuote } from '../src/main/etf/yahoo';
import { KNOWN_TICKERS } from '../src/main/etf/knownTickers';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ts = (iso: string) => Date.parse(iso) / 1000;
const chart = (opts: { price?: number | null; closes?: (number | null)[]; stamps?: number[]; gmtoffset?: number; currency?: string; exchange?: string } = {}) => ({
  chart: {
    error: null,
    result: [{
      meta: { regularMarketPrice: opts.price === undefined ? 105.25 : opts.price ?? undefined, currency: opts.currency ?? 'EUR', fullExchangeName: opts.exchange ?? 'Milan', gmtoffset: opts.gmtoffset ?? 3600 },
      timestamp: opts.stamps ?? [ts('2026-11-11T08:00:00Z'), ts('2026-11-12T08:00:00Z')],
      indicators: { quote: [{ close: opts.closes ?? [104, 105.25] }] },
    }],
  },
});
const fetchOf = (response: () => Response | Promise<Response>) => vi.fn(async () => response()) as unknown as typeof fetch;

describe('prezzi da Yahoo Finance (F29)', () => {
  it('legge prezzo, data dell\'ultima chiusura, valuta e borsa; richiede l\'URL giusto con il ticker codificato', async () => {
    const f = fetchOf(() => json(chart()));
    const r = await fetchYahooQuote('VWCE.MI', f);
    expect(r).toEqual({ ok: true, quote: { price: 105.25, priceDate: '2026-11-12', currency: 'EUR', exchange: 'Milan' } });
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(url).toBe('https://query1.finance.yahoo.com/v8/finance/chart/VWCE.MI?range=5d&interval=1d');
    expect((init.headers as Record<string, string>)['User-Agent']).toContain('Mozilla');
    await fetchYahooQuote('A&B/C', f);
    expect((f as unknown as { mock: { calls: [string][] } }).mock.calls[1][0]).toContain('/chart/A%26B%2FC?');
  });

  it('l\'indirizzo base è sostituibile (solo per i test) e gli slash finali non contano', async () => {
    const f = fetchOf(() => json(chart()));
    await fetchYahooQuote('X', f, 1000, 'http://127.0.0.1:9999/');
    expect((f as unknown as { mock: { calls: [string][] } }).mock.calls[0][0]).toBe('http://127.0.0.1:9999/v8/finance/chart/X?range=5d&interval=1d');
  });

  it('salta le chiusure nulle finali (mercato aperto) e usa l\'ultima valida per la data', async () => {
    const r = await fetchYahooQuote('X', fetchOf(() => json(chart({ closes: [100, 101, null], stamps: [ts('2026-11-10T08:00:00Z'), ts('2026-11-11T08:00:00Z'), ts('2026-11-12T08:00:00Z')] }))));
    expect(r).toMatchObject({ ok: true, quote: { priceDate: '2026-11-11' } });
  });

  it('senza prezzo di mercato usa l\'ultima chiusura', async () => {
    const r = await fetchYahooQuote('X', fetchOf(() => json(chart({ price: null, closes: [99.5, 101.2345678] }))));
    expect(r).toMatchObject({ ok: true, quote: { price: 101.2346 } });
  });

  it('la data tiene conto del fuso della borsa (gmtoffset)', async () => {
    // 00:30 UTC del 13 con borsa a UTC−5 = 19:30 del 12
    const r = await fetchYahooQuote('X', fetchOf(() => json(chart({ gmtoffset: -18000, stamps: [ts('2026-11-11T14:30:00Z'), ts('2026-11-13T00:30:00Z')] }))));
    expect(r).toMatchObject({ ok: true, quote: { priceDate: '2026-11-12' } });
  });

  it('errori HTTP con messaggi chiari', async () => {
    expect(await fetchYahooQuote('X', fetchOf(() => json({}, 429)))).toEqual({ ok: false, message: 'Troppe richieste a Yahoo Finance: riprova tra poco' });
    expect(await fetchYahooQuote('ZZZ', fetchOf(() => json({}, 404)))).toEqual({ ok: false, message: 'Ticker «ZZZ» non trovato su Yahoo Finance' });
    expect(await fetchYahooQuote('X', fetchOf(() => json({}, 503)))).toEqual({ ok: false, message: 'Yahoo Finance ha risposto HTTP 503' });
  });

  it('risposte anomale: JSON non valido, errore di Yahoo, nessun risultato, nessun prezzo', async () => {
    expect(await fetchYahooQuote('X', fetchOf(() => new Response('<html>', { status: 200 })))).toMatchObject({ ok: false, message: 'Risposta di Yahoo Finance non valida' });
    expect(await fetchYahooQuote('X', fetchOf(() => json({ chart: { error: { description: 'No data found, symbol may be delisted' }, result: null } })))).toEqual({ ok: false, message: 'No data found, symbol may be delisted' });
    expect(await fetchYahooQuote('X', fetchOf(() => json({ chart: { result: [] } })))).toMatchObject({ ok: false, message: 'Nessun dato per «X»' });
    expect(await fetchYahooQuote('X', fetchOf(() => json(chart({ price: null, closes: [null, null] }))))).toMatchObject({ ok: false, message: 'Prezzo non disponibile per «X»' });
    expect(await fetchYahooQuote('X', fetchOf(() => json(chart({ price: 0, closes: [0, 0] }))))).toMatchObject({ ok: false });
  });

  it('connessione fallita e timeout non sollevano errori', async () => {
    const down = vi.fn(async () => { throw new Error('getaddrinfo ENOTFOUND'); }) as unknown as typeof fetch;
    expect(await fetchYahooQuote('X', down)).toEqual({ ok: false, message: 'Connessione a Yahoo Finance non riuscita: getaddrinfo ENOTFOUND' });
    const hang = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_res, rej) => {
      init.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    })) as unknown as typeof fetch;
    expect(await fetchYahooQuote('X', hang, 30)).toEqual({ ok: false, message: 'Yahoo Finance non ha risposto in tempo' });
  });

  it('i ticker noti sono quelli di updateEtfPrices.php (9 ISIN, formato valido)', () => {
    expect(Object.keys(KNOWN_TICKERS)).toHaveLength(9);
    for (const isin of Object.keys(KNOWN_TICKERS)) expect(isin).toMatch(/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/);
    expect(KNOWN_TICKERS.IE00B3XXRP09).toBe('VUSA.MI');
    expect(KNOWN_TICKERS.LU1900066033).toBe('SEMI.PA');
    expect(KNOWN_TICKERS.IE00B5L8K969).toBe('CEMA.MI');
    expect(KNOWN_TICKERS.IE00BK5BC891).toBe('XMLC.MI');
  });
});
