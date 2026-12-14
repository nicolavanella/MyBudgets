import { useCallback, useState } from 'react';
import { nextSort, type SortState } from './sort';

/** Stato di ordinamento di una tabella: `toggle(chiave)` percorre crescente -> decrescente -> nessuno. */
export function useSort() {
  const [sort, setSort] = useState<SortState>(null);
  const toggle = useCallback((key: string) => setSort((s) => nextSort(s, key)), []);
  return { sort, toggle };
}
