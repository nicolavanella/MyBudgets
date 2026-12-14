import type { EtfOperation, EtfPosition, EtfRecap } from '../../shared/types';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round6 = (n: number) => Math.round((n + Number.EPSILON) * 1_000_000) / 1_000_000;

/** Oltre questi giorni una quotazione è segnalata come «vecchia» (come nell'app PHP). */
export const OLD_PRICE_DAYS = 7;

export const groupKey = (isin: string, broker: string, tags: string | null | undefined) => `${isin}|${broker}|${tags ?? ''}`;

export interface PriceInfo {
  price: number | null;
  price_date: string | null;
  symbol: string | null;
}

/** Giorni interi tra una data 'AAAA-MM-GG' e `now`. */
export function daysSince(isoDate: string, now: Date): number {
  return Math.floor((now.getTime() - Date.parse(`${isoDate}T00:00:00Z`)) / 86_400_000);
}

/**
 * Raggruppa le operazioni per ISIN + broker + tag e calcola le posizioni (come etf.php, etf2.php):
 *  - quantità = acquistate − vendute;  investito = totale degli acquisti − totale delle vendite;
 *  - prezzo medio = investito / quantità (se la quantità è positiva);
 *  - prezzo: ultima quotazione di `etf_price` (comune a tutti i gruppi dello stesso ISIN); se manca si usa il
 *    prezzo medio e la posizione è «stimata»; se la quotazione ha più di 7 giorni è «vecchia»;
 *  - valore = quantità × prezzo, P/L = valore − investito, P/L % = P/L / investito.
 * Valore e P/L esistono solo per quantità positive. Lo strumento è quello dell'operazione più recente del gruppo.
 */
export function buildGroups(operations: EtfOperation[], prices: Map<string, PriceInfo>, now: Date): EtfPosition[] {
  const ordered = [...operations].sort((a, b) =>
    a.data_operazione === b.data_operazione ? a.id - b.id : a.data_operazione < b.data_operazione ? -1 : 1,
  );
  const groups = new Map<string, { isin: string; titolo: string; broker: string; tags: string; quantity: number; invested: number; commissions: number; operations: number }>();

  for (const op of ordered) {
    const tags = op.tags ?? '';
    const key = groupKey(op.isin, op.broker, tags);
    const g = groups.get(key) ?? { isin: op.isin, titolo: op.titolo, broker: op.broker, tags, quantity: 0, invested: 0, commissions: 0, operations: 0 };
    const sign = op.operazione === 'VENDITA' ? -1 : 1;
    g.quantity += sign * Number(op.quantita);
    g.invested += sign * Number(op.totale);
    g.commissions += Number(op.commissione ?? 0);
    g.operations += 1;
    if (op.titolo) g.titolo = op.titolo; // l'ultima operazione (più recente) prevale
    groups.set(key, g);
  }

  return [...groups.entries()]
    .map(([key, g]): EtfPosition => {
      const quantity = round6(g.quantity);
      const invested = round2(g.invested);
      const avgPrice = quantity > 0 ? round6(invested / quantity) : 0;
      const info = prices.get(g.isin);
      const hasPrice = info?.price !== null && info?.price !== undefined && Number(info.price) > 0 && Boolean(info.price_date);
      const priceStatus = hasPrice ? (daysSince(info!.price_date as string, now) > OLD_PRICE_DAYS ? 'old' : 'current') : 'estimated';
      const displayPrice = hasPrice ? Number(info!.price) : quantity > 0 ? avgPrice : null;
      const value = quantity > 0 && displayPrice !== null ? round2(quantity * displayPrice) : null;
      const pl = value !== null ? round2(value - invested) : null;
      return {
        key,
        isin: g.isin,
        titolo: g.titolo,
        broker: g.broker,
        tags: g.tags,
        quantity,
        invested,
        commissions: round2(g.commissions),
        avgPrice,
        price: hasPrice ? Number(info!.price) : null,
        priceDate: hasPrice ? (info!.price_date as string) : null,
        priceStatus,
        displayPrice,
        symbol: info?.symbol ?? null,
        value,
        pl,
        plPct: pl !== null && invested > 0 ? round2((pl / invested) * 100) : null,
        operations: g.operations,
      };
    })
    .sort((a, b) => (a.isin === b.isin ? (a.broker === b.broker ? a.tags.localeCompare(b.tags) : a.broker.localeCompare(b.broker)) : a.isin.localeCompare(b.isin)));
}

/** Recap sulle posizioni aperte (quantità > 0): numero di ETF distinti, quantità, capitale investito, valore attuale. */
export function buildRecap(positions: EtfPosition[]): EtfRecap {
  const open = positions.filter((p) => p.quantity > 0);
  return {
    count: new Set(open.map((p) => p.isin)).size,
    quantity: round6(open.reduce((a, p) => a + p.quantity, 0)),
    invested: round2(open.reduce((a, p) => a + p.invested, 0)),
    value: round2(open.reduce((a, p) => a + (p.value ?? 0), 0)),
  };
}
