/** Logica di ordinamento delle tabelle (cliccando sul titolo di una colonna). Funzioni pure, testate. */

export type SortDirection = 'asc' | 'desc';
export type SortState = { key: string; direction: SortDirection } | null;
export type SortValue = string | number | null | undefined;

/**
 * Ciclo dei clic su un titolo: crescente -> decrescente -> nessun ordine
 * (si torna all'ordine originale). Cliccando un'altra colonna si riparte da crescente.
 */
export function nextSort(current: SortState, key: string): SortState {
  if (!current || current.key !== key) return { key, direction: 'asc' };
  return current.direction === 'asc' ? { key, direction: 'desc' } : null;
}

// Confronto "all'italiana": ignora maiuscole e accenti, e ordina i numeri nei testi in modo naturale (2 < 10).
const collator = new Intl.Collator('it', { numeric: true, sensitivity: 'base' });

const isEmpty = (v: SortValue) => v === null || v === undefined || v === '';

/**
 * Restituisce una COPIA ordinata. I valori mancanti stanno sempre in fondo
 * (in entrambi i versi) e l'ordinamento è stabile: a parità di valore resta
 * l'ordine originale.
 */
export function sortRows<T>(rows: T[], sort: SortState, getValue: (row: T, key: string) => SortValue): T[] {
  if (!sort) return [...rows];
  const sign = sort.direction === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: getValue(row, sort.key) }))
    .sort((a, b) => {
      const aEmpty = isEmpty(a.value);
      const bEmpty = isEmpty(b.value);
      if (aEmpty || bEmpty) return aEmpty === bEmpty ? a.index - b.index : aEmpty ? 1 : -1;
      const cmp =
        typeof a.value === 'number' && typeof b.value === 'number'
          ? a.value - b.value
          : collator.compare(String(a.value), String(b.value));
      return cmp !== 0 ? cmp * sign : a.index - b.index;
    })
    .map((x) => x.row);
}
