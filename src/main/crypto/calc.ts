import type { CryptoOperation, CryptoPosition, CryptoRecap } from '../../shared/types';
import { daysSince, OLD_PRICE_DAYS } from '../etf/calc';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Le crypto si frazionano fino all'ottavo decimale (1 satoshi = 0,00000001 BTC). */
export const round8 = (n: number) => Math.round((n + Number.EPSILON) * 100_000_000) / 100_000_000;

/** Sotto questa quantità una posizione è considerata chiusa (residui di arrotondamento). */
export const QUANTITY_EPSILON = 0.000_000_005;

export const groupKey = (symbol: string, platform: string, tags: string | null | undefined) => `${symbol}|${platform}|${tags ?? ''}`;

export interface CryptoPriceInfo {
  price: number | null;
  price_date: string | null;
  ticker: string | null;
}

/**
 * Raggruppa le operazioni per simbolo + piattaforma + tag e calcola le posizioni, con le stesse regole degli ETF:
 *  - quantità = acquistate − vendute;  investito = totale degli acquisti − totale delle vendite;
 *  - prezzo medio = investito / quantità (se la quantità è positiva);
 *  - prezzo: ultima quotazione di `crypto_price` (comune a tutti i gruppi dello stesso simbolo); se manca si usa
 *    il prezzo medio e la posizione è «stimata»; se la quotazione ha più di 7 giorni è «vecchia»;
 *  - valore = quantità × prezzo, P/L = valore − investito. Valore e P/L esistono solo per quantità positive.
 */
export function buildGroups(operations: CryptoOperation[], prices: Map<string, CryptoPriceInfo>, now: Date): CryptoPosition[] {
  const ordered = [...operations].sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
  const groups = new Map<string, { symbol: string; name: string; platform: string; tags: string; quantity: number; invested: number; fees: number; operations: number }>();

  for (const op of ordered) {
    const tags = op.tags ?? '';
    const key = groupKey(op.symbol, op.platform, tags);
    const g = groups.get(key) ?? { symbol: op.symbol, name: op.name, platform: op.platform, tags, quantity: 0, invested: 0, fees: 0, operations: 0 };
    const sign = op.operation === 'SELL' ? -1 : 1;
    g.quantity += sign * Number(op.quantity);
    g.invested += sign * Number(op.total);
    g.fees += Number(op.fee ?? 0);
    g.operations += 1;
    if (op.name) g.name = op.name; // l'ultima operazione (più recente) prevale
    groups.set(key, g);
  }

  return [...groups.entries()]
    .map(([key, g]): CryptoPosition => {
      const rounded = round8(g.quantity);
      const quantity = Math.abs(rounded) < QUANTITY_EPSILON ? 0 : rounded;
      const invested = round2(g.invested);
      const avgPrice = quantity > 0 ? round8(invested / quantity) : 0;
      const info = prices.get(g.symbol);
      const hasPrice = info?.price !== null && info?.price !== undefined && Number(info.price) > 0 && Boolean(info.price_date);
      const priceStatus = hasPrice ? (daysSince(info!.price_date as string, now) > OLD_PRICE_DAYS ? 'old' : 'current') : 'estimated';
      const displayPrice = hasPrice ? Number(info!.price) : quantity > 0 ? avgPrice : null;
      const value = quantity > 0 && displayPrice !== null ? round2(quantity * displayPrice) : null;
      const pl = value !== null ? round2(value - invested) : null;
      return {
        key, symbol: g.symbol, name: g.name, platform: g.platform, tags: g.tags,
        quantity, invested, fees: round2(g.fees), avgPrice,
        price: hasPrice ? Number(info!.price) : null,
        priceDate: hasPrice ? (info!.price_date as string) : null,
        priceStatus, displayPrice, ticker: info?.ticker ?? null, value, pl,
        plPct: pl !== null && invested > 0 ? round2((pl / invested) * 100) : null,
        operations: g.operations,
      };
    })
    .sort((a, b) => (a.symbol === b.symbol ? (a.platform === b.platform ? a.tags.localeCompare(b.tags) : a.platform.localeCompare(b.platform)) : a.symbol.localeCompare(b.symbol)));
}

/** Recap sulle posizioni aperte (quantità > 0): crypto distinte, capitale investito, valore attuale e P/L. */
export function buildRecap(positions: CryptoPosition[]): CryptoRecap {
  const open = positions.filter((p) => p.quantity > 0);
  const invested = round2(open.reduce((a, p) => a + p.invested, 0));
  const value = round2(open.reduce((a, p) => a + (p.value ?? 0), 0));
  return { count: new Set(open.map((p) => p.symbol)).size, invested, value, pl: round2(value - invested) };
}

/**
 * Contributo delle crypto al Recap annuale (0.9.0):
 *  - `invested`: investito NETTO dell'anno = totale degli acquisti − totale delle vendite delle operazioni di quell'anno;
 *  - `profit`: P/L (valore attuale − investito) delle posizioni ancora APERTE, assegnato all'anno della prima
 *    operazione del gruppo (come per gli investimenti, che usano la data di inizio). Le posizioni chiuse contano
 *    solo attraverso l'investito netto.
 */
export function recapByYear(operations: CryptoOperation[], prices: Map<string, CryptoPriceInfo>, now: Date): Map<number, { invested: number; profit: number }> {
  const out = new Map<number, { invested: number; profit: number }>();
  const slot = (year: number) => {
    const s = out.get(year) ?? { invested: 0, profit: 0 };
    out.set(year, s);
    return s;
  };
  const firstYear = new Map<string, number>();
  for (const op of operations) {
    const year = Number(op.date.slice(0, 4));
    slot(year).invested += (op.operation === 'SELL' ? -1 : 1) * Number(op.total);
    const key = groupKey(op.symbol, op.platform, op.tags);
    const known = firstYear.get(key);
    if (known === undefined || year < known) firstYear.set(key, year);
  }
  for (const g of buildGroups(operations, prices, now)) {
    if (g.quantity > 0 && g.pl !== null) slot(firstYear.get(g.key) as number).profit += g.pl;
  }
  for (const s of out.values()) { s.invested = round2(s.invested); s.profit = round2(s.profit); }
  return out;
}
