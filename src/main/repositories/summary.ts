import type { Period, SummaryData, SummaryLine } from '../../shared/types';

/** Riga già unita a categoria, come serve al riepilogo. */
export interface SummaryInputRow {
  date: string;
  amount: number;
  categoryID: number;
  categoryName: string;
  categoryPriority: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Numero di mesi su cui calcolare le medie (stessa logica dell'app PHP):
 *  - mese: 1;
 *  - anno: i mesi trascorsi se è l'anno corrente, altrimenti 12;
 *  - tutto: mesi tra la prima e l'ultima operazione (estremi inclusi), min 1.
 * `rows` deve essere ordinato per data crescente.
 */
export function monthsForAverage(period: Period, rows: { date: string }[], now: Date): number {
  if (period.filter === 'month') return 1;
  if (period.filter === 'year') return period.year === now.getFullYear() ? now.getMonth() + 1 : 12;
  if (rows.length === 0) return 1;
  const first = rows[0].date;
  const last = rows[rows.length - 1].date;
  const diff =
    (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
    (Number(last.slice(5, 7)) - Number(first.slice(5, 7))) +
    1;
  return Math.max(1, diff);
}

/**
 * Costruisce il riepilogo per categoria e per priorità (0 = principali,
 * altre = extra). Funzione pura: facile da testare con `now` iniettato.
 */
export function buildSummary(rows: SummaryInputRow[], period: Period, now: Date = new Date(), monthsOverride?: number): SummaryData {
  // `monthsOverride`: con una ricerca attiva i mesi della media restano quelli del periodo, non delle sole righe trovate.
  const months = monthsOverride ?? monthsForAverage(period, rows, now);
  const total = rows.reduce((acc, r) => acc + r.amount, 0);

  const line = (amount: number, count: number): SummaryLine => ({
    count,
    amount: round2(amount),
    avgPerMonth: round2(amount / months),
    pct: total > 0 ? round2((amount / total) * 100) : 0,
  });

  const categories = new Map<number, { name: string; priority: number; amount: number; count: number }>();
  const priority = { principali: { amount: 0, count: 0 }, extra: { amount: 0, count: 0 } };

  for (const r of rows) {
    const cat = categories.get(r.categoryID) ?? { name: r.categoryName, priority: Number(r.categoryPriority), amount: 0, count: 0 };
    cat.amount += r.amount;
    cat.count += 1;
    categories.set(r.categoryID, cat);

    const bucket = Number(r.categoryPriority) === 0 ? priority.principali : priority.extra;
    bucket.amount += r.amount;
    bucket.count += 1;
  }

  const byCategory = [...categories.entries()]
    .filter(([, c]) => c.amount > 0) // come PHP: escluse le categorie a zero
    .map(([id, c]) => ({ categoryID: id, categoryName: c.name, categoryPriority: c.priority, ...line(c.amount, c.count) }))
    .sort((a, b) => a.categoryID - b.categoryID); // ordine originale della tabella category (per id)

  return {
    count: rows.length,
    total: round2(total),
    months,
    byCategory,
    byPriority: {
      principali: line(priority.principali.amount, priority.principali.count),
      extra: line(priority.extra.amount, priority.extra.count),
    },
  };
}
