import { Fragment, type ReactNode } from 'react';
import type { SortState } from '../lib/sort';
import { SortableTh } from './SortableTh';

/** Colonna di una tabella con colonne nascondibili (vedi `ColumnPicker`). */
export interface TableColumn<T, N = never> {
  /** Chiave breve della colonna (la chiave salvata tra le nascoste è `<tableId>.<key>`). */
  key: string;
  label: string;
  numeric?: boolean;
  /** Sempre visibile: identifica la riga, non si può nascondere. */
  locked?: boolean;
  /** Chiave con cui si ordina cliccando sul titolo (default: `key`). */
  sortKey?: string;
  testId?: string;
  /** Classe aggiuntiva della cella (es. verde/rosso del P/L). */
  cellClass?: (row: T) => string | undefined;
  title?: (row: T) => string | undefined;
  cell: (row: T) => ReactNode;
  /** Contenuto della cella nelle righe annidate (operazioni di un gruppo); assente = cella vuota. */
  nested?: (child: N) => ReactNode;
}

interface Expandable<T, N> {
  isOpen: (row: T) => boolean;
  toggle: (row: T) => void;
  children: (row: T) => N[];
  childKey: (child: N) => string | number;
  childTestId: string;
}

interface Props<T, N> {
  tableId: string;
  testId?: string;
  columns: TableColumn<T, N>[];
  /** Chiavi complete nascoste (`<tableId>.<key>`). */
  hidden: string[];
  sort: SortState;
  onSort: (key: string) => void;
  rows: T[];
  rowKey: (row: T) => string | number;
  rowTestId: string;
  rowAttrs?: (row: T) => Record<string, string>;
  /** Pulsanti nell'ultima colonna delle righe principali. */
  actions?: (row: T) => ReactNode;
  /** Pulsanti nell'ultima colonna delle righe annidate. */
  nestedActions?: (child: N) => ReactNode;
  expandable?: Expandable<T, N>;
  /** Mostra il messaggio «vuoto» solo a dati caricati. */
  loaded: boolean;
  emptyText: string;
  emptyTestId?: string;
}

/** Colonne di `columns` da mostrare, dato l'elenco delle nascoste. */
export const visibleColumns = <T, N>(tableId: string, columns: TableColumn<T, N>[], hidden: string[]) =>
  columns.filter((c) => c.locked || !hidden.includes(`${tableId}.${c.key}`));

/**
 * Tabella a colonne configurabili usata da ETF e Crypto: ogni colonna sa disegnare la propria cella (anche nelle
 * righe annidate dei gruppi), quindi nascondere una colonna toglie in modo coerente titolo e celle di tutte le righe.
 */
export function ColumnTable<T, N = never>({
  tableId, testId, columns, hidden, sort, onSort, rows, rowKey, rowTestId, rowAttrs, actions, nestedActions, expandable, loaded, emptyText, emptyTestId,
}: Props<T, N>) {
  const cols = visibleColumns(tableId, columns, hidden);
  const hasActions = Boolean(actions || nestedActions);
  const span = cols.length + (expandable ? 1 : 0) + (hasActions ? 1 : 0);

  return (
    <div className="table-scroll">
      <table data-testid={testId}>
        <thead>
          <tr>
            {expandable && <th />}
            {cols.map((c) => (
              <SortableTh key={c.key} label={c.label} sortKey={c.sortKey ?? c.key} sort={sort} onSort={onSort} numeric={c.numeric} />
            ))}
            {hasActions && <th className="actions" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const open = expandable?.isOpen(row) ?? false;
            return (
              <Fragment key={rowKey(row)}>
                <tr
                  data-testid={rowTestId}
                  className={expandable ? 'clickable group-row' : undefined}
                  onClick={expandable ? () => expandable.toggle(row) : undefined}
                  {...(rowAttrs?.(row) ?? {})}
                >
                  {expandable && <td className="caret-cell" aria-hidden="true">{open ? '▾' : '▸'}</td>}
                  {cols.map((c) => (
                    <td
                      key={c.key}
                      className={[c.numeric ? 'num' : 'text', c.cellClass?.(row)].filter(Boolean).join(' ')}
                      data-testid={c.testId}
                      title={c.title?.(row)}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                  {hasActions && (actions ? <td className="actions" onClick={(e) => e.stopPropagation()}>{actions(row)}</td> : <td />)}
                </tr>
                {open && expandable?.children(row).map((child) => (
                  <tr key={expandable.childKey(child)} className="nested" data-testid={expandable.childTestId}>
                    <td />
                    {cols.map((c) => <td key={c.key} className={c.numeric ? 'num' : 'text'}>{c.nested ? c.nested(child) : null}</td>)}
                    {nestedActions ? <td className="actions" onClick={(e) => e.stopPropagation()}>{nestedActions(child)}</td> : <td />}
                  </tr>
                ))}
              </Fragment>
            );
          })}
          {loaded && rows.length === 0 && <tr><td colSpan={span} className="empty" data-testid={emptyTestId}>{emptyText}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Gruppo del `ColumnPicker` costruito dalle colonne di una tabella (le chiavi diventano `<tableId>.<key>`). */
export const toPickerGroup = <T, N>(tableId: string, label: string, columns: TableColumn<T, N>[]) => ({
  id: tableId,
  label,
  columns: columns.map((c) => ({ key: `${tableId}.${c.key}`, label: c.label, locked: c.locked })),
});
