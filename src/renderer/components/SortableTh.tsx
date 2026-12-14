import type { SortState } from '../lib/sort';

interface Props {
  label: string;
  sortKey: string;
  sort: SortState;
  onSort: (key: string) => void;
  /** Colonna numerica: titolo e indicatore allineati a destra come i valori. */
  numeric?: boolean;
}

/**
 * Titolo di colonna cliccabile (anche da tastiera con Invio/Spazio).
 * Mostra ▲/▼ sulla colonna ordinata; lo spazio dell'indicatore è sempre
 * riservato, così le colonne non si spostano quando cambia l'ordinamento.
 */
export function SortableTh({ label, sortKey, sort, onSort, numeric }: Props) {
  const active = sort?.key === sortKey;
  const ariaSort = active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th
      className={`sortable${numeric ? ' num' : ''}`}
      aria-sort={ariaSort}
      tabIndex={0}
      title="Clicca per ordinare"
      data-testid={`sort-${sortKey}`}
      onClick={() => onSort(sortKey)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSort(sortKey);
        }
      }}
    >
      {label}
      <span className="sort-ind" aria-hidden="true">{active ? (sort.direction === 'asc' ? '▲' : '▼') : ''}</span>
    </th>
  );
}
