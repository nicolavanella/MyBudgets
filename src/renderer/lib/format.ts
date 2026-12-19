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

/**
 * Anni selezionabili nel filtro Anno: dal primo anno in cui c'è una voce (entrate, spese, risparmi, investimenti;
 * vedi `getFirstEntryYear`) fino a un anno nel futuro, in ordine crescente.
 *  - Senza voci (`null`) si parte dall'anno corrente.
 *  - L'anno corrente c'è sempre (anche se la prima voce è futura) e così l'anno eventualmente già selezionato
 *    (`selectedYear`), per non lasciare il menu senza valore.
 */
export function yearOptions(firstEntryYear: number | null = null, now: Date = new Date(), selectedYear?: number): number[] {
  const current = now.getFullYear();
  const known = [firstEntryYear, selectedYear].filter((y): y is number => typeof y === 'number' && Number.isInteger(y));
  const from = Math.min(current, ...known);
  const to = Math.max(current + 1, ...known);
  const out: number[] = [];
  for (let y = from; y <= to; y++) out.push(y);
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

/** Dimensione leggibile: «12 B», «3,4 KB», «1,2 MB». */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${new Intl.NumberFormat('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)} ${units[i]}`;
}

/** Data e ora salvate in UTC ('AAAA-MM-GG HH:MM:SS') mostrate nell'ora locale: «10/11/2026, 18:30». */
export function formatDateTimeUtc(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(`${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Quantità (anche frazionarie): fino a 6 decimali, senza zeri inutili («12», «0,333333»). */
export function formatQuantity(value: unknown): string {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return '';
  return new Intl.NumberFormat('it-IT', { maximumFractionDigits: 6, useGrouping: 'always' }).format(n);
}

/** Prezzo unitario in euro con 2-4 decimali («105,25 €», «105,2548 €»). */
export function formatPrice(value: unknown): string {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return '';
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: 'always' }).format(n);
}

/** Quantità di una crypto: fino a 8 decimali (1 satoshi = 0,00000001 BTC). */
export function formatCryptoQuantity(value: unknown): string {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return '';
  return new Intl.NumberFormat('it-IT', { maximumFractionDigits: 8, useGrouping: 'always' }).format(n);
}

/** Prezzo unitario di una crypto in euro: 2 decimali, fino a 8 se servono (monete dal valore molto basso). */
export function formatCryptoPrice(value: unknown): string {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return '';
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 8, useGrouping: 'always' }).format(n);
}
