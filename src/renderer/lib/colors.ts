import type { Lookups } from '../../shared/types';

/**
 * Colori dei grafici. Le serie e le categorie usano il colore (`categorygroup.color`) del
 * proprio gruppo; se manca o non è valido si ripiega su un valore predefinito per tipo.
 */
export type TypeKey = 'INCOME' | 'EXPENSE' | 'SAVING' | 'INVESTMENT';

export const DEFAULT_TYPE_COLORS: Record<TypeKey, string> = {
  INCOME: '#198754',
  EXPENSE: '#dc3545',
  SAVING: '#0dcaf0',
  INVESTMENT: '#ffc107',
};
export const NEUTRAL_COLOR = '#6c757d';

export const isHexColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value);

/** Colore di ciascun tipo: quello del primo gruppo (per id) di quel tipo che ne ha uno valido. */
export function typeColors(groups: { type: string; color: string | null }[]): Record<TypeKey, string> {
  const out = { ...DEFAULT_TYPE_COLORS };
  for (const type of Object.keys(out) as TypeKey[]) {
    const group = groups.find((g) => g.type === type && isHexColor(g.color));
    if (group) out[type] = group.color as string;
  }
  return out;
}

/** Colore del gruppo a cui appartiene una categoria (con ripiego sul colore predefinito del tipo). */
export function categoryBaseColor(lookups: Lookups, categoryId: number): string {
  const category = lookups.categories.find((c) => c.id === categoryId);
  if (!category) return NEUTRAL_COLOR;
  if (isHexColor(category.groupColor)) return category.groupColor;
  return DEFAULT_TYPE_COLORS[category.groupType as TypeKey] ?? NEUTRAL_COLOR;
}

// ── conversione RGB ⇄ HSL ───────────────────────────────────────────────
function hexToHsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Stesso colore, più scuro (diminuisce la luminosità di `amount`, da 0 a 1; mai sotto il 15%). */
export function darken(hex: string, amount: number): string {
  const [h, s, l] = hexToHsl(hex);
  return hslToHex(h, s, clamp(l - amount, 0.15, 0.95));
}

/**
 * Colore di una categoria in base alla priorità: la priorità 0 (principali) usa il colore del gruppo;
 * le altre una sfumatura più scura dello STESSO colore (rosso diverso per le spese), sempre più scura
 * al crescere della priorità.
 */
export function priorityColor(base: string, priority: number): string {
  const p = Math.max(0, Math.trunc(Number(priority) || 0));
  return p === 0 ? base : darken(base, Math.min(0.16 + 0.1 * (p - 1), 0.5));
}

/** `n` sfumature distinte dello stesso colore (per distinguere le categorie di uno stesso gruppo). */
export function shadesOf(base: string, n: number): string[] {
  if (n <= 1) return [base];
  const [h, s, l] = hexToHsl(base);
  const top = clamp(l + 0.2, 0.3, 0.82);
  const bottom = clamp(l - 0.22, 0.2, top - 0.1);
  return Array.from({ length: n }, (_, i) => hslToHex(h, s, top - ((top - bottom) * i) / (n - 1)));
}
