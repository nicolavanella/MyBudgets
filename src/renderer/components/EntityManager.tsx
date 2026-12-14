import { useMemo, useState, type ReactNode } from 'react';
import { ENTITIES, type EntityKey, type FieldMeta } from '../../shared/entities';
import type { Lookups, Period, Row } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { formatDate, formatMoney, formatNumber, lookupLabel } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { EntityFormModal } from './EntityFormModal';

export interface ExtraColumn {
  key: string;
  label: string;
  render: (row: Row) => ReactNode;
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
}

/**
 * Elenco + creazione/modifica/eliminazione di una qualsiasi entità.
 * Tabella e form sono generati dai metadati condivisi in `ENTITIES`.
 */
export function EntityManager({
  entityKey, lookups, period, loadRows, extraColumns = [], sumField, onChanged, onRowClick, selectedId, title,
}: Props) {
  const meta = ENTITIES[entityKey];
  const periodKey = period ? `${period.filter}-${period.month}-${period.year}` : '';
  const { data: rows, error, reload } = useAsync<Row[]>(
    () => (loadRows ? loadRows() : api.listEntities(entityKey, period)),
    [entityKey, periodKey],
  );
  const [editing, setEditing] = useState<{ row?: Row } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const columns = useMemo(
    () => meta.listColumns.map((name) => meta.fields.find((f) => f.name === name) as FieldMeta),
    [meta],
  );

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

  const cell = (f: FieldMeta, row: Row): ReactNode => {
    const v = row[f.name];
    if (f.type === 'select') return lookupLabel(lookups, f.lookup, v);
    if (f.type === 'date') return formatDate(v);
    if (f.type === 'bool') return Number(v) ? '✓' : '';
    if (f.type === 'number') return formatMoney(v, String(row.currency ?? 'EUR'));
    return v === null || v === undefined ? '' : String(v);
  };

  const total = sumField && rows ? rows.reduce((acc, r) => acc + Number(r[sumField] ?? 0), 0) : null;

  return (
    <section className="card" data-testid={`manager-${entityKey}`}>
      <div className="card-head">
        <h3>{title ?? meta.labelPlural}</h3>
        <button className="primary" onClick={() => setEditing({})} data-testid={`new-${entityKey}`}>＋ Nuovo/a</button>
      </div>
      {error && <p className="error">{error}</p>}
      {message && <p className="error" role="alert">{message}</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((f) => <th key={f.name}>{f.label}</th>)}
              {extraColumns.map((c) => <th key={c.key}>{c.label}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((row) => (
              <tr
                key={String(row.id)}
                className={[onRowClick ? 'clickable' : '', selectedId === row.id ? 'selected' : ''].join(' ')}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((f) => <td key={f.name} className={f.type === 'number' ? 'num' : undefined}>{cell(f, row)}</td>)}
                {extraColumns.map((c) => <td key={c.key} className="num">{c.render(row)}</td>)}
                <td className="actions" onClick={(e) => e.stopPropagation()}>
                  <button title="Modifica" aria-label="Modifica" onClick={() => setEditing({ row })}>✎</button>
                  <button title="Elimina" aria-label="Elimina" className="danger" onClick={() => remove(row)}>🗑</button>
                </td>
              </tr>
            ))}
            {rows && rows.length === 0 && (
              <tr><td colSpan={columns.length + extraColumns.length + 1} className="empty">Nessun elemento</td></tr>
            )}
          </tbody>
          {total !== null && rows && rows.length > 0 && (
            <tfoot><tr><td colSpan={columns.length + extraColumns.length + 1}><b>Totale: {formatNumber(total)}</b></td></tr></tfoot>
          )}
        </table>
      </div>
      {editing && (
        <EntityFormModal meta={meta} lookups={lookups} initial={editing.row} onSave={save} onCancel={() => setEditing(null)} />
      )}
    </section>
  );
}
