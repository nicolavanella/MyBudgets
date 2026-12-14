import type { InvestmentsCharts, Row, SavingsCharts, SavingsSlice } from '../../shared/types';
import { normalizeText } from '../../shared/text';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Somma degli importi attuali per etichetta (le sole somme positive finiscono nella torta), dal valore maggiore. */
function slices(entries: { key: string; label: string; amount: number }[]): SavingsSlice[] {
  const map = new Map<string, { label: string; value: number }>();
  for (const e of entries) {
    const slot = map.get(e.key) ?? { label: e.label, value: 0 };
    slot.value += e.amount;
    map.set(e.key, slot);
  }
  const positive = [...map.values()].filter((s) => s.value > 0);
  const total = positive.reduce((a, s) => a + s.value, 0);
  return positive
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    .map((s) => ({ label: s.label, value: round2(s.value), percent: total > 0 ? round2((s.value / total) * 100) : 0 }));
}

/** Campo dell'importo su cui si calcolano i grafici: risparmi = importo attuale, investimenti = importo investito. */
type AmountField = 'currentAmount' | 'investedAmount';

interface AmountCharts {
  byName: SavingsSlice[];
  byAccount: SavingsSlice[];
  yearly: { year: number; value: number; cumulative: number }[];
}

/**
 * Dati dei grafici di Risparmi e Investimenti, sull'importo indicato da `field`:
 *  - torta «per nome» e «per conto»: dalle voci che l'elenco mostra (`shown`: filtro Data e ricerca già applicati);
 *    le voci con lo stesso nome (senza maiuscole/accenti) si sommano; solo le somme positive;
 *  - barre per anno: da TUTTE le voci (`all`, il filtro Data non si applica perché il grafico è già per anno):
 *    `value` = importo dell'anno, `cumulative` = totale con gli anni precedenti. Gli anni vanno dal primo all'ultimo
 *    con dati, compresi quelli vuoti (il cumulato prosegue).
 *  - `gainsByYear` (facoltativo, oggi non usato): guadagni dovuti al valore attuale da sommare al totale di ciascun anno;
 *    è il punto in cui aggiungerli per gli investimenti.
 */
export function buildAmountCharts(
  shown: Row[], all: Row[], accountNames: Map<number, string>, field: AmountField, gainsByYear?: Map<number, number>,
): AmountCharts {
  const byName = slices(shown.map((r) => {
    const label = String(r.name ?? '').trim() || '(senza nome)';
    return { key: normalizeText(label), label, amount: Number(r[field] ?? 0) };
  }));
  const byAccount = slices(shown.map((r) => {
    const id = Number(r.accountID);
    return { key: String(id), label: accountNames.get(id) ?? `Conto ${id}`, amount: Number(r[field] ?? 0) };
  }));

  // Gli investimenti hanno la data di inizio in `startDate`, gli altri in `date`.
  const dateField = field === 'investedAmount' ? 'startDate' : 'date';
  const perYear = new Map<number, number>();
  for (const r of all) {
    const year = Number(String(r[dateField] ?? '').slice(0, 4));
    if (!Number.isFinite(year) || year <= 0) continue;
    perYear.set(year, (perYear.get(year) ?? 0) + Number(r[field] ?? 0));
  }
  const yearly: AmountCharts['yearly'] = [];
  if (perYear.size > 0) {
    const years = [...perYear.keys()];
    let cumulative = 0;
    for (let y = Math.min(...years); y <= Math.max(...years); y++) {
      const value = perYear.get(y) ?? 0;
      cumulative += value + (gainsByYear?.get(y) ?? 0);
      yearly.push({ year: y, value: round2(value), cumulative: round2(cumulative) });
    }
  }
  return { byName, byAccount, yearly };
}

/** Grafici di Risparmi (importo attuale); `yearly[].saved` = risparmiato nell'anno. */
export function buildSavingsCharts(shown: Row[], all: Row[], accountNames: Map<number, string>): SavingsCharts {
  const c = buildAmountCharts(shown, all, accountNames, 'currentAmount');
  return { byName: c.byName, byAccount: c.byAccount, yearly: c.yearly.map((y) => ({ year: y.year, saved: y.value, cumulative: y.cumulative })) };
}

/** Grafici di Investimenti (importo investito); `yearly[].invested` = investito nell'anno. */
export function buildInvestmentsCharts(shown: Row[], all: Row[], accountNames: Map<number, string>): InvestmentsCharts {
  const c = buildAmountCharts(shown, all, accountNames, 'investedAmount');
  return { byName: c.byName, byAccount: c.byAccount, yearly: c.yearly.map((y) => ({ year: y.year, invested: y.value, cumulative: y.cumulative })) };
}
