import { useMemo, useState, type ReactNode } from 'react';
import { CATEGORY_TYPE_LABELS, type CategoryType } from '../../shared/categoryTypes';
import { ENTITIES, type EntityKey, type FieldMeta } from '../../shared/entities';
import type { Lookups, Period, Row } from '../../shared/types';
import { api, errorMessage, files } from '../lib/api';
import { formatDate, formatMoney, formatNumber, lookupLabel } from '../lib/format';
import { sortRows, type SortValue } from '../lib/sort';
import { useAsync } from '../lib/useAsync';
import { useSort } from '../lib/useSort';
import { EntityFormModal } from './EntityFormModal';
import { SortableTh } from './SortableTh';

export interface ExtraColumn {
  key: string;
  label: string;
  render: (row: Row) => ReactNode;
  /** Valore usato per ordinare la colonna cliccando sul titolo. */
  sortValue?: (row: Row) => SortValue;
}

interface Props {
  entityKey: EntityKey;
  lookups: Lookups;
  period?: Period;
  /** Sostituisce il caricamento standard (es. conti con saldo calcolato). */
  loadRows?: () => Promise<Row[]>;
  extraColumns?: ExtraColumn[];
  /** Campo numerico di cui mostrare il totale in fondo. */
  sumField?: string;
  /** Chiamata dopo ogni creazione/modifica/eliminazione riuscita. */
  onChanged?: () => void;
  onRowClick?: (row: Row) => void;
  selectedId?: number;
  title?: string;
  /** Mostra il pulsante «Esporta CSV» (esporta il periodo corrente, se presente). */
  exportable?: boolean;
  /** Mostra il pulsante «Importa CSV» (solo per le spese). */
  importable?: boolean;
  /** Testo di ricerca (già «ritardato»): restringe l'elenco, il totale e l'esportazione. */
  search?: string;
  /** Colonne nascoste (nomi dei campi / chiavi delle colonne extra); `name`, `date` e `startDate` restano sempre visibili. */
  hiddenColumns?: string[];
}

/** Colonne che identificano la riga: non si possono nascondere. */
const LOCKED_COLUMNS = ['name', 'date', 'startDate'];

/** Gruppo del selettore colonne (`ColumnPicker`) per la tabella di un'entità, con le sue colonne extra. */
export function entityPickerGroup(entityKey: EntityKey, extraColumns: ExtraColumn[] = []) {
  const meta = ENTITIES[entityKey];
  const named = meta.listColumns.map((name) => meta.fields.find((f) => f.name === name) as FieldMeta);
  return {
    id: entityKey,
    label: '',
    columns: [
      ...named.map((f) => ({ key: f.name, label: f.label, locked: LOCKED_COLUMNS.includes(f.name) })),
      ...extraColumns.map((c) => ({ key: c.key, label: c.label })),
    ],
  };
}

/**
 * Elenco + creazione/modifica/eliminazione di una qualsiasi entità.
 * Tabella e form sono generati dai metadati condivisi in `ENTITIES`.
 * Cliccando sul titolo di una colonna le righe si ordinano (vedi `lib/sort`).
 */
export function EntityManager({
  entityKey, lookups, period, loadRows, extraColumns = [], sumField, onChanged, onRowClick, selectedId, title, exportable, importable, search, hiddenColumns = [],
}: Props) {
  const meta = ENTITIES[entityKey];
  const periodKey = period ? `${period.filter}-${period.month}-${period.year}` : '';
  const { data: rows, error, reload } = useAsync<Row[]>(
    () => (loadRows ? loadRows() : api.listEntities(entityKey, period, search || undefined)),
    [entityKey, periodKey, search ?? ''],
  );
  const [editing, setEditing] = useState<{ row?: Row } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const { sort, toggle } = useSort();

  const columns = useMemo(
    () => meta.listColumns
      .filter((name) => LOCKED_COLUMNS.includes(name) || !hiddenColumns.includes(name))
      .map((name) => meta.fields.find((f) => f.name === name) as FieldMeta),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meta, hiddenColumns.join('|')],
  );
  const shownExtra = extraColumns.filter((c) => !hiddenColumns.includes(c.key));

  const changed = () => { reload(); onChanged?.(); };

  async function save(data: Row) {
    if (editing?.row) await api.updateEntity(entityKey, Number(editing.row.id), data);
    else await api.createEntity(entityKey, data);
    setEditing(null);
    setMessage(null);
    changed();
  }

  async function remove(row: Row) {
    if (!window.confirm(`Eliminare ${meta.label.toLowerCase()} «${String(row.name ?? row.id)}»?`)) return;
    try {
      await api.deleteEntity(entityKey, Number(row.id));
      setMessage(null);
      changed();
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }

  async function exportCsv() {
    try {
      const res = await api.exportEntityCsv(entityKey, period, search || undefined);
      const saved = await files.save(res.suggestedName, res.csv);
      setMessage(null);
      setImportErrors([]);
      setInfo(saved ? `CSV salvato: ${res.count} ${res.count === 1 ? 'riga' : 'righe'}.` : null);
    } catch (err) {
      setInfo(null);
      setMessage(errorMessage(err));
    }
  }

  async function importCsv() {
    try {
      const text = await files.open();
      if (text === null) return;
      const res = await api.importExpensesCsv(text);
      setMessage(null);
      setImportErrors(res.errors.map((e) => `Riga ${e.line}: ${e.message}`));
      setInfo(
        res.errors.length === 0
          ? `Importate ${res.imported} ${res.imported === 1 ? 'spesa' : 'spese'}.`
          : 'Nessuna spesa importata: correggi gli errori e riprova.',
      );
      if (res.imported > 0) changed();
    } catch (err) {
      setImportErrors([]);
      setInfo(null);
      setMessage(errorMessage(err));
    }
  }

  const isNumeric = (f: FieldMeta) => f.type === 'number' || f.type === 'int';

  /** Testo mostrato in cella (e usato per ordinare i campi con nome/etichetta). */
  const display = (f: FieldMeta, row: Row): string => {
    const v = row[f.name];
    if (v === null || v === undefined) return '';
    if (f.type === 'select') {
      if (f.options) {
        const text = f.options.find((o) => o.value === String(v))?.label;
        return text ?? CATEGORY_TYPE_LABELS[v as CategoryType] ?? String(v);
      }
      return lookupLabel(lookups, f.lookup, v);
    }
    if (f.type === 'date') return formatDate(v);
    if (f.type === 'bool') return Number(v) ? '✓' : '';
    if (f.type === 'number') return formatMoney(v, String(row.currency ?? 'EUR'));
    return String(v);
  };

  /** Valore con cui ordinare: etichetta per i riferimenti, numero per gli importi, ISO per le date. */
  const sortValue = (row: Row, key: string): SortValue => {
    const extra = extraColumns.find((c) => c.key === key);
    if (extra) return extra.sortValue?.(row);
    const f = columns.find((c) => c.name === key);
    if (!f) return undefined;
    const v = row[f.name];
    if (v === null || v === undefined) return undefined;
    if (f.type === 'number' || f.type === 'int' || f.type === 'bool') return Number(v);
    if (f.type === 'select') return display(f, row);
    return String(v);
  };

  const sorted = useMemo(
    () => sortRows(rows ?? [], sort, sortValue),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, sort, lookups],
  );

  const total = sumField && rows ? rows.reduce((acc, r) => acc + Number(r[sumField] ?? 0), 0) : null;

  return (
    <section className="card" data-testid={`manager-${entityKey}`}>
      <div className="card-head">
        <h3>{title ?? meta.labelPlural}</h3>
        <div className="buttons">
          {importable && (
            <button onClick={importCsv} data-testid={`import-${entityKey}`}>⭱ Importa CSV</button>
          )}
          {exportable && (
            <button onClick={exportCsv} data-testid={`export-${entityKey}`}>⭳ Esporta CSV</button>
          )}
          <button className="primary" onClick={() => setEditing({})} data-testid={`new-${entityKey}`}>＋ Nuovo/a</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {search?.trim() && rows && (
        <p className="muted" data-testid="search-count">
          {rows.length === 0 ? 'Nessun risultato' : `${rows.length} ${rows.length === 1 ? 'risultato' : 'risultati'}`} per «{search.trim()}»
        </p>
      )}
      {message && <p className="error" role="alert">{message}</p>}
      {info && <p className={importErrors.length > 0 ? 'error' : 'info'} data-testid={`csv-info-${entityKey}`}>{info}</p>}
      {importErrors.length > 0 && (
        <ul className="error" data-testid={`import-errors-${entityKey}`}>
          {importErrors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {columns.map((f) => (
                <SortableTh key={f.name} label={f.label} sortKey={f.name} sort={sort} onSort={toggle} numeric={isNumeric(f)} />
              ))}
              {shownExtra.map((c) => (
                <SortableTh key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={toggle} numeric />
              ))}
              <th className="actions" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr
                key={String(row.id)}
                className={[onRowClick ? 'clickable' : '', selectedId === row.id ? 'selected' : ''].join(' ')}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((f) => {
                  const content = display(f, row);
                  if (f.name === 'color' && content) {
                    return (
                      <td key={f.name} className="text" title={content}>
                        <span className="swatch" style={{ background: content }} aria-hidden="true" /> {content}
                      </td>
                    );
                  }
                  return isNumeric(f)
                    ? <td key={f.name} className="num">{f.type === 'int' ? String(row[f.name] ?? '') : content}</td>
                    : <td key={f.name} className="text" title={content}>{content}</td>;
                })}
                {shownExtra.map((c) => <td key={c.key} className="num">{c.render(row)}</td>)}
                <td className="actions" onClick={(e) => e.stopPropagation()}>
                  <button title="Modifica" aria-label="Modifica" onClick={() => setEditing({ row })}>✎</button>
                  <button title="Elimina" aria-label="Elimina" className="danger" onClick={() => remove(row)}>🗑</button>
                </td>
              </tr>
            ))}
            {rows && rows.length === 0 && (
              <tr><td colSpan={columns.length + shownExtra.length + 1} className="empty">Nessun elemento</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {total !== null && rows && rows.length > 0 && <div className="table-total">Totale: {formatNumber(total)}</div>}
      {editing && (
        <EntityFormModal meta={meta} lookups={lookups} initial={editing.row} onSave={save} onCancel={() => setEditing(null)} />
      )}
    </section>
  );
}
