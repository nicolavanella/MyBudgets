import type { Row, SavingsCharts, SavingsSlice } from '../../shared/types';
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

/**
 * Dati dei grafici della pagina Risparmi, sull'IMPORTO ATTUALE delle voci (come il Recap):
 *  - torta «per nome» e «per conto»: dalle voci che l'elenco mostra (`shown`: filtro Data e ricerca già applicati);
 *    le voci con lo stesso nome (senza maiuscole/accenti) si sommano;
 *  - barre per anno: da TUTTE le voci (`all`, il filtro Data non si applica perché il grafico è già per anno):
 *    `saved` = importo risparmiato nell'anno, `cumulative` = totale con gli anni precedenti. Gli anni vanno dal
 *    primo all'ultimo con dati, compresi quelli senza risparmi (il cumulato prosegue).
 */
export function buildSavingsCharts(shown: Row[], all: Row[], accountNames: Map<number, string>): SavingsCharts {
  const byName = slices(shown.map((r) => {
    const label = String(r.name ?? '').trim() || '(senza nome)';
    return { key: normalizeText(label), label, amount: Number(r.currentAmount ?? 0) };
  }));
  const byAccount = slices(shown.map((r) => {
    const id = Number(r.accountID);
    return { key: String(id), label: accountNames.get(id) ?? `Conto ${id}`, amount: Number(r.currentAmount ?? 0) };
  }));

  const perYear = new Map<number, number>();
  for (const r of all) {
    const year = Number(String(r.date ?? '').slice(0, 4));
    if (!Number.isFinite(year) || year <= 0) continue;
    perYear.set(year, (perYear.get(year) ?? 0) + Number(r.currentAmount ?? 0));
  }
  const yearly: SavingsCharts['yearly'] = [];
  if (perYear.size > 0) {
    const years = [...perYear.keys()];
    let cumulative = 0;
    for (let y = Math.min(...years); y <= Math.max(...years); y++) {
      const saved = perYear.get(y) ?? 0;
      cumulative += saved;
      yearly.push({ year: y, saved: round2(saved), cumulative: round2(cumulative) });
    }
  }
  return { byName, byAccount, yearly };
}
