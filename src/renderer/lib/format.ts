import type { Lookups, Period } from '../../shared/types';

export const MONTH_NAMES = [
  'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
  'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre',
];

/**
 * Importo formattato all'italiana (es. "1.234,50 €"); valuta sconosciuta -> numero + codice.
 * `useGrouping: 'always'` mantiene il separatore delle migliaia anche a 4 cifre
 * (di default l'italiano scrive "1234,50"), come faceva number_format dell'app PHP.
 */
export function formatMoney(value: unknown, currency = 'EUR'): string {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  try {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency, useGrouping: 'always' }).format(n);
  } catch {
    return `${new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, useGrouping: 'always' }).format(n)} ${currency}`;
  }
}

export function formatNumber(value: unknown, digits = 2): string {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return '';
  return new Intl.NumberFormat('it-IT', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always' }).format(n);
}

/** 'AAAA-MM-GG' -> 'GG/MM/AAAA' (le altre stringhe restano invariate). */
export function formatDate(value: unknown): string {
  if (typeof value !== 'string') return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
}

export function todayIso(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function defaultPeriod(filter: Period['filter'] = 'month', now: Date = new Date()): Period {
  return { filter, month: now.getMonth() + 1, year: now.getFullYear() };
}

/** Anni selezionabili: da 5 anni fa a un anno nel futuro (come l'app PHP). */
export function yearOptions(now: Date = new Date()): number[] {
  const y = now.getFullYear();
  const out: number[] = [];
  for (let i = y - 5; i <= y + 1; i++) out.push(i);
  return out;
}

/** Nome leggibile del valore di un campo `select` (conto, categoria, ...). */
export function lookupLabel(lookups: Lookups | null, lookup: string | undefined, value: unknown): string {
  if (!lookups || value === null || value === undefined || value === '') return '';
  switch (lookup) {
    case 'account': return lookups.accounts.find((a) => a.id === Number(value))?.name ?? `#${value}`;
    case 'category': return lookups.categories.find((c) => c.id === Number(value))?.name ?? `#${value}`;
    case 'categorygroup': return lookups.categoryGroups.find((g) => g.id === Number(value))?.name ?? `#${value}`;
    case 'payer': return lookups.payers.find((p) => p.id === Number(value))?.name ?? `#${value}`;
    case 'currency': return String(value);
    default: return String(value);
  }
}
