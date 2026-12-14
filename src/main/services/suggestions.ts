import type { EntrySuggestions, Row } from '../../shared/types';
import type { Database } from '../db/database';
import { normalizeText } from '../../shared/text';

/** Numero massimo di voci distinte restituite (le più recenti): il form le filtra mentre si scrive. */
const MAX_ITEMS = 500;

/**
 * Costruisce i suggerimenti di completamento da righe di spese o entrate (qualsiasi ordine).
 *
 *  - Nomi: uno per nome «normalizzato» (senza maiuscole/accenti); mostra la grafia dell'ultima voce,
 *    con la descrizione dell'ultima voce che ne ha una e la categoria PIÙ USATA con quel nome
 *    (a parità, la più recente): è la categoria che si propone quando si sceglie quel nome.
 *  - Descrizioni: testi distinti, dal più recente, con il nome della voce a cui appartengono, così il
 *    form può mettere in cima quelle dello stesso nome.
 */
export function buildSuggestions(rows: Row[]): EntrySuggestions {
  // Dalla più recente: data decrescente, a parità id decrescente.
  const sorted = [...rows].sort((a, b) => {
    const da = String(a.date ?? '');
    const dbb = String(b.date ?? '');
    return da === dbb ? Number(b.id) - Number(a.id) : da < dbb ? 1 : -1;
  });

  interface NameAcc { name: string; description: string; categoryCounts: Map<number, number>; firstCategory: number | null; count: number }
  const names = new Map<string, NameAcc>();
  const descriptions = new Map<string, { text: string; name: string }>();

  for (const r of sorted) {
    const name = String(r.name ?? '').trim();
    if (!name) continue;
    const key = normalizeText(name);
    let acc = names.get(key);
    if (!acc) {
      acc = { name, description: '', categoryCounts: new Map(), firstCategory: null, count: 0 };
      names.set(key, acc);
    }
    acc.count += 1;
    const description = String(r.description ?? '').trim();
    if (!acc.description && description) acc.description = description;
    const category = r.categoryID === null || r.categoryID === undefined ? null : Number(r.categoryID);
    if (category !== null && Number.isFinite(category)) {
      if (acc.firstCategory === null) acc.firstCategory = category; // la più recente
      acc.categoryCounts.set(category, (acc.categoryCounts.get(category) ?? 0) + 1);
    }
    if (description) {
      const dkey = normalizeText(description);
      if (!descriptions.has(dkey)) descriptions.set(dkey, { text: description, name });
    }
  }

  const nameList = [...names.values()].slice(0, MAX_ITEMS).map((acc) => {
    let best: number | null = null;
    let bestCount = 0;
    for (const [category, count] of acc.categoryCounts) {
      // `categoryCounts` conserva l'ordine di inserimento (dalla più recente): a parità resta la più recente.
      if (count > bestCount) { best = category; bestCount = count; }
    }
    return { name: acc.name, description: acc.description, categoryID: best, count: acc.count };
  });
  return { names: nameList, descriptions: [...descriptions.values()].slice(0, MAX_ITEMS) };
}

/** Suggerimenti per il form di Nuova spesa / Nuova entrata, ricavati dalle voci dell'utente. */
export async function getEntrySuggestions(db: Database, userId: number, kind: 'expense' | 'income'): Promise<EntrySuggestions> {
  // Il nome della tabella proviene da un valore già validato (solo 'expense' o 'income'), mai dall'input.
  const table = kind === 'income' ? 'income' : 'expense';
  const rows = await db.query<Row>(`SELECT \`id\`, \`date\`, \`name\`, \`description\`, \`categoryID\` FROM \`${table}\` WHERE \`userID\` = ?`, [userId]);
  return buildSuggestions(rows);
}
