import { entityPickerGroup } from '../components/EntityManager';
import type { PickerGroup } from '../components/ColumnPicker';
import { ACCOUNT_PICKER_GROUPS } from '../pages/AccountsPage';
import { CRYPTO_PICKER_GROUPS } from '../pages/CryptoPage';
import { ETF_PICKER_GROUPS } from '../pages/EtfPage';

/** Sezioni con il menu «Colonne»: nome mostrato e colonne (quelle bloccate non si possono nascondere). */
export const COLUMN_SECTION_INFO: Record<string, { label: string; groups: PickerGroup[] }> = {
  expense: { label: 'Spese', groups: [entityPickerGroup('expense')] },
  income: { label: 'Entrate', groups: [entityPickerGroup('income')] },
  saving: { label: 'Risparmi', groups: [entityPickerGroup('saving')] },
  investment: { label: 'Investimenti', groups: [entityPickerGroup('investment')] },
  etf: { label: 'ETF', groups: ETF_PICKER_GROUPS },
  crypto: { label: 'Crypto', groups: CRYPTO_PICKER_GROUPS },
  account: { label: 'Conti', groups: ACCOUNT_PICKER_GROUPS },
};

/** Sezione e (se presente) utente di una chiave di `app_settings` che contiene colonne nascoste; `null` per le altre chiavi. */
export function parseColumnSettingKey(key: string): { section: string; userId: number | null } | null {
  let m = /^columns\.default:(\w+)$/.exec(key);
  if (m) return { section: m[1], userId: null };
  m = /^columns:(\d+):(\w+)$/.exec(key);
  return m ? { section: m[2], userId: Number(m[1]) } : null;
}

/** Nomi leggibili delle colonne di una sezione, per mostrare «Note, Tag» invece di `["notes","tags"]`. */
export function columnLabels(section: string, keys: string[]): string[] {
  const all = new Map((COLUMN_SECTION_INFO[section]?.groups ?? []).flatMap((g) => g.columns.map((c) => [c.key, g.label ? `${g.label}: ${c.label}` : c.label] as const)));
  return keys.map((k) => all.get(k) ?? k);
}

/** Descrizione leggibile di una riga di `app_settings` (valore grezzo per le chiavi che non riguardano le colonne). */
export function describeSetting(key: string, value: string | null): string {
  const info = parseColumnSettingKey(key);
  if (!info) return value ?? '';
  try {
    const hidden = JSON.parse(value ?? '[]') as string[];
    return hidden.length === 0 ? 'Nessuna colonna nascosta' : `Nascoste: ${columnLabels(info.section, hidden).join(', ')}`;
  } catch {
    return value ?? '';
  }
}
