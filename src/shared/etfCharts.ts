import type { CryptoPosition, EtfPosition } from './types';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Nome della fetta per le posizioni senza tag. */
export const NO_TAG_LABEL = 'Senza tag';

/** Separa i tag di una posizione (virgola o punto e virgola), senza vuoti né doppioni (maiuscole ignorate). */
export function splitTags(tags: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(tags ?? '').split(/[,;]/)) {
    const tag = part.trim();
    const key = tag.toLowerCase();
    if (tag && !seen.has(key)) {
      seen.add(key);
      out.push(tag);
    }
  }
  return out;
}

export interface PositionBar {
  label: string;
  invested: number;
  value: number;
}

/**
 * Dati del grafico a barre: una coppia (investito, valore attuale) per ogni posizione aperta.
 * L'etichetta è il nome dello strumento; se lo stesso strumento compare in più posizioni (broker o tag
 * diversi) si aggiungono broker e tag per distinguerle.
 */
export function positionBars(positions: EtfPosition[]): PositionBar[] {
  const open = positions.filter((p) => p.quantity > 0);
  const titles = new Map<string, number>();
  for (const p of open) titles.set(p.titolo, (titles.get(p.titolo) ?? 0) + 1);
  return open.map((p) => {
    const extra = [p.broker, p.tags].filter(Boolean).join(' · ');
    return {
      label: (titles.get(p.titolo) ?? 0) > 1 && extra ? `${p.titolo} (${extra})` : p.titolo,
      invested: round2(p.invested),
      value: round2(p.value ?? 0),
    };
  });
}

export interface TagSlice {
  tag: string;
  value: number;
  /** Percentuale sul totale del portafoglio rappresentato (0-100, 2 decimali). */
  percent: number;
}

/**
 * Distribuzione del VALORE ATTUALE per tag. Una posizione con più tag divide il proprio valore in parti
 * uguali tra i suoi tag, così la somma delle fette è sempre il valore totale delle posizioni; le posizioni
 * senza tag vanno in «Senza tag». I tag uguali a meno di maiuscole si sommano (vale la prima grafia).
 * Ordinate dal valore maggiore al minore; le fette a valore zero sono omesse.
 */
export function tagDistribution(positions: EtfPosition[]): TagSlice[] {
  return distributeByTag(positions);
}

/** Come `tagDistribution`, per qualsiasi posizione con quantità, valore e tag (ETF e crypto). */
export function distributeByTag(positions: { quantity: number; value: number | null; tags: string }[]): TagSlice[] {
  const slices = new Map<string, { tag: string; value: number }>();
  let total = 0;
  for (const p of positions) {
    if (p.quantity <= 0 || !p.value || p.value <= 0) continue;
    const tags = splitTags(p.tags);
    const labels = tags.length > 0 ? tags : [NO_TAG_LABEL];
    const share = p.value / labels.length;
    for (const label of labels) {
      const key = label.toLowerCase();
      const slice = slices.get(key) ?? { tag: label, value: 0 };
      slice.value += share;
      slices.set(key, slice);
    }
    total += p.value;
  }
  return [...slices.values()]
    .sort((a, b) => b.value - a.value || a.tag.localeCompare(b.tag))
    .map((s) => ({ tag: s.tag, value: round2(s.value), percent: total > 0 ? round2((s.value / total) * 100) : 0 }));
}

/** Barre per le crypto: stessa logica degli ETF (etichetta = nome; con più posizioni dello stesso nome si aggiungono piattaforma e tag). */
export function cryptoPositionBars(positions: CryptoPosition[]): PositionBar[] {
  const open = positions.filter((p) => p.quantity > 0);
  const names = new Map<string, number>();
  for (const p of open) names.set(p.name, (names.get(p.name) ?? 0) + 1);
  return open.map((p) => {
    const extra = [p.platform, p.tags].filter(Boolean).join(' · ');
    return {
      label: (names.get(p.name) ?? 0) > 1 && extra ? `${p.name} (${extra})` : p.name,
      invested: round2(p.invested),
      value: round2(p.value ?? 0),
    };
  });
}

/**
 * Distribuzione del valore attuale delle crypto PER MONETA: più posizioni dello stesso simbolo (piattaforme o tag
 * diversi) si sommano. Etichetta = simbolo. Ordinate dal valore maggiore; solo posizioni aperte con valore.
 */
export function cryptoSymbolDistribution(positions: CryptoPosition[]): TagSlice[] {
  const bySymbol = new Map<string, number>();
  let total = 0;
  for (const p of positions) {
    if (p.quantity <= 0 || !p.value || p.value <= 0) continue;
    bySymbol.set(p.symbol, (bySymbol.get(p.symbol) ?? 0) + p.value);
    total += p.value;
  }
  return [...bySymbol.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([symbol, value]) => ({ tag: symbol, value: round2(value), percent: total > 0 ? round2((value / total) * 100) : 0 }));
}
