/**
 * Recupero del prezzo da Yahoo Finance (endpoint «chart», NON ufficiale: può cambiare o limitare le richieste).
 * Replica `updateEtfPrices.php`: ultimo prezzo di mercato, data dell'ultima chiusura valida, valuta e borsa.
 * `fetchFn` è iniettabile per poter provare tutti i casi senza rete.
 */
export interface YahooQuote {
  price: number;
  /** Data dell'ultima chiusura valida ('AAAA-MM-GG', nel fuso orario della borsa). */
  priceDate: string;
  currency: string | null;
  exchange: string | null;
}

export type YahooResult = { ok: true; quote: YahooQuote } | { ok: false; message: string };

interface YahooChart {
  chart?: {
    error?: { description?: string } | null;
    result?: {
      meta?: { regularMarketPrice?: number; currency?: string; exchangeName?: string; fullExchangeName?: string; gmtoffset?: number };
      timestamp?: number[];
      indicators?: { quote?: { close?: (number | null)[] }[] };
    }[] | null;
  };
}

export const YAHOO_BASE_URL = 'https://query1.finance.yahoo.com';

export async function fetchYahooQuote(symbol: string, fetchFn: typeof fetch, timeoutMs = 15_000, baseUrl: string = YAHOO_BASE_URL): Promise<YahooResult> {
  const url = `${baseUrl.replace(/\/+$/, '')}/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MyBudgets)', Accept: 'application/json' },
    });
    if (res.status === 429) return { ok: false, message: 'Troppe richieste a Yahoo Finance: riprova tra poco' };
    if (res.status === 404) return { ok: false, message: `Ticker «${symbol}» non trovato su Yahoo Finance` };
    if (!res.ok) return { ok: false, message: `Yahoo Finance ha risposto HTTP ${res.status}` };

    let json: YahooChart;
    try {
      json = (await res.json()) as YahooChart;
    } catch {
      return { ok: false, message: 'Risposta di Yahoo Finance non valida' };
    }
    if (json.chart?.error) return { ok: false, message: json.chart.error.description ?? `Ticker «${symbol}» non valido` };
    const result = json.chart?.result?.[0];
    if (!result) return { ok: false, message: `Nessun dato per «${symbol}»` };

    // Ultima chiusura valida (le ultime posizioni possono essere nulle se il mercato è ancora aperto)
    const closes = result.indicators?.quote?.[0]?.close ?? [];
    const stamps = result.timestamp ?? [];
    let lastIndex = -1;
    for (let i = closes.length - 1; i >= 0; i--) {
      if (typeof closes[i] === 'number' && Number.isFinite(closes[i] as number)) { lastIndex = i; break; }
    }
    const metaPrice = result.meta?.regularMarketPrice;
    const price = typeof metaPrice === 'number' && metaPrice > 0 ? metaPrice : lastIndex >= 0 ? (closes[lastIndex] as number) : NaN;
    if (!Number.isFinite(price) || price <= 0) return { ok: false, message: `Prezzo non disponibile per «${symbol}»` };
    if (lastIndex < 0 || !stamps[lastIndex]) return { ok: false, message: `Data della quotazione non disponibile per «${symbol}»` };

    const offset = result.meta?.gmtoffset ?? 0;
    const priceDate = new Date((stamps[lastIndex] + offset) * 1000).toISOString().slice(0, 10);
    return {
      ok: true,
      quote: {
        price: Math.round((price + Number.EPSILON) * 10_000) / 10_000,
        priceDate,
        currency: result.meta?.currency ?? null,
        exchange: result.meta?.fullExchangeName ?? result.meta?.exchangeName ?? null,
      },
    };
  } catch (err) {
    const aborted = (err as { name?: string }).name === 'AbortError';
    return { ok: false, message: aborted ? 'Yahoo Finance non ha risposto in tempo' : `Connessione a Yahoo Finance non riuscita: ${(err as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}
