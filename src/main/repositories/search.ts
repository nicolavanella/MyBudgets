import type { EntityKey } from '../../shared/entities';
import type { Lookups, Row } from '../../shared/types';
import { normalizeText } from '../../shared/text';

/**
 * Ricerca testuale nelle pagine Spese, Entrate, Risparmi e Investimenti.
 *
 * Regole:
 *  - testo libero diviso in parole: devono comparire TUTTE (in qualsiasi campo);
 *  - ignora maiuscole e accenti («caffè» trova «Caffe»);
 *  - campi: nome, descrizione, categoria, data, conto e tag (i tag esistono solo in Spese e Entrate);
 *  - la data si cerca come appare (`05/11/2026`, `5/11/2026`, `11/2026`) o in formato ISO (`2026-11`).
 * Il filtro lavora sulle righe già lette (i dati sono pochi) per poter ignorare gli accenti,
 * cosa che il LIKE di SQLite non fa.
 */

export { normalizeText };

/** Parole da cercare (vuoto = nessun filtro). Lunghezza massima 200 caratteri. */
export function parseSearchTerms(search: unknown): string[] {
  const text = typeof search === 'string' ? search.slice(0, 200) : '';
  return normalizeText(text).split(/\s+/).filter(Boolean);
}

/** Forme in cui si può cercare una data ISO: AAAA-MM-GG, GG/MM/AAAA e G/M/AAAA. */
export function dateForms(iso: unknown): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  if (!m) return [];
  const [, y, mo, d] = m;
  return [`${y}-${mo}-${d}`, `${d}/${mo}/${y}`, `${Number(d)}/${Number(mo)}/${y}`];
}

export interface SearchableFields {
  name?: unknown;
  description?: unknown;
  tags?: unknown;
  categoryName?: unknown;
  accountName?: unknown;
  date?: unknown;
}

export function rowMatches(fields: SearchableFields, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const haystacks = [fields.name, fields.description, fields.tags, fields.categoryName, fields.accountName, ...dateForms(fields.date)].map(normalizeText);
  return terms.every((term) => haystacks.some((h) => h.includes(term)));
}

/** Ricerca nelle operazioni ETF: strumento, ISIN, broker, tag, tipo di operazione (acquisto/vendita) e data. */
export function etfRowMatches(
  op: { titolo?: unknown; isin?: unknown; broker?: unknown; tags?: unknown; operazione?: unknown; data_operazione?: unknown },
  terms: string[],
): boolean {
  if (terms.length === 0) return true;
  const haystacks = [op.titolo, op.isin, op.broker, op.tags, op.operazione, ...dateForms(op.data_operazione)].map(normalizeText);
  return terms.every((term) => haystacks.some((h) => h.includes(term)));
}

/** Ricerca nelle operazioni crypto: nome, simbolo, piattaforma, tag, tipo di operazione (acquisto/vendita) e data. */
export function cryptoRowMatches(
  op: { name?: unknown; symbol?: unknown; platform?: unknown; tags?: unknown; operation?: unknown; date?: unknown },
  terms: string[],
): boolean {
  if (terms.length === 0) return true;
  const kind = op.operation === 'SELL' ? 'vendita sell' : op.operation === 'BUY' ? 'acquisto buy' : op.operation;
  const haystacks = [op.name, op.symbol, op.platform, op.tags, kind, ...dateForms(op.date)].map(normalizeText);
  return terms.every((term) => haystacks.some((h) => h.includes(term)));
}

/** Entità ricercabili e colonna della loro data. */
const SEARCHABLE: Partial<Record<EntityKey, string>> = {
  expense: 'date',
  income: 'date',
  saving: 'date',
  investment: 'startDate',
  account: 'date', // Conti (0.11.0): ricerca in nome, descrizione, banca, IBAN, BIC/SWIFT e valuta
};

export const isSearchable = (key: EntityKey) => key in SEARCHABLE;

/** Filtra le righe di un'entità ricercabile; per le altre restituisce le righe invariate. */
export function filterEntityRows(key: EntityKey, rows: Row[], lookups: Lookups, terms: string[]): Row[] {
  if (key === 'account') {
    // Conti: nome, descrizione, banca, IBAN, BIC/SWIFT e valuta (non hanno categoria, conto né tag).
    if (terms.length === 0) return rows;
    return rows.filter((r) => {
      const haystacks = [r.name, r.description, r.bank, r.iban, r.BIC_SWIFT, r.currency].map(normalizeText);
      return terms.every((term) => haystacks.some((h) => h.includes(term)));
    });
  }
  const dateColumn = SEARCHABLE[key];
  if (!dateColumn || terms.length === 0) return rows;
  const category = new Map(lookups.categories.map((c) => [c.id, c.name]));
  const account = new Map(lookups.accounts.map((a) => [a.id, a.name]));
  return rows.filter((r) =>
    rowMatches(
      {
        name: r.name, description: r.description, tags: r.tags, date: r[dateColumn],
        categoryName: category.get(Number(r.categoryID)), accountName: account.get(Number(r.accountID)),
      },
      terms,
    ),
  );
}
