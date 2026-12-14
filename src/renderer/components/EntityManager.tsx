import { useMemo, useState, type ReactNode } from 'react';
import { ENTITIES, type EntityKey, type FieldMeta } from '../../shared/entities';
import type { Lookups, Period, Row } from '../../shared/types';
import { api, errorMessage, files } from '../lib/api';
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
  /** Mostra il pulsante «Esporta CSV» (esporta il periodo corrente, se presente). */
  exportable?: boolean;
}

/**
 * Elenco + creazione/modifica/eliminazione di una qualsiasi entità.
 * Tabella e form sono generati dai metadati condivisi in `ENTITIES`.
 */
export function EntityManager({
  entityKey, lookups, period, loadRows, extraColumns = [], sumField, onChanged, onRowClick, selectedId, title, exportable,
}: Props) {
  const meta = ENTITIES[entityKey];
  const periodKey = period ? `${period.filter}-${period.month}-${period.year}` : '';
  const { data: rows, error, reload } = useAsync<Row[]>(
    () => (loadRows ? loadRows() : api.listEntities(entityKey, period)),
    [entityKey, periodKey],
  );
  const [editing, setEditing] = useState<{ row?: Row } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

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

  async function exportCsv() {
    try {
      const res = await api.exportEntityCsv(entityKey, period);
      const saved = await files.save(res.suggestedName, res.csv);
      setMessage(null);
      setInfo(saved ? `CSV salvato: ${res.count} ${res.count === 1 ? 'riga' : 'righe'}.` : null);
    } catch (err) {
      setInfo(null);
      setMessage(errorMessage(err));
    }
  }

  const isNumeric = (f: FieldMeta) => f.type === 'number' || f.type === 'int';

  const cell = (f: FieldMeta, row: Row): ReactNode => {
    const v = row[f.name];
    if (f.type === 'select') return lookupLabel(lookups, f.lookup, v);
    if (f.type === 'date') return formatDate(v);
    if (f.type === 'bool') return Number(v) ? '✓' : '';
    if (f.type === 'number') return formatMoney(v, String(row.currency ?? 'EUR'));
    if (f.type === 'int') return v === null || v === undefined ? '' : String(v);
    return v === null || v === undefined ? '' : String(v);
  };

  const total = sumField && rows ? rows.reduce((acc, r) => acc + Number(r[sumField] ?? 0), 0) : null;

  return (
    <section className="card" data-testid={`manager-${entityKey}`}>
      <div className="card-head">
        <h3>{title ?? meta.labelPlural}</h3>
        <div className="buttons">
          {exportable && (
            <button onClick={exportCsv} data-testid={`export-${entityKey}`}>⭳ Esporta CSV</button>
          )}
          <button className="primary" onClick={() => setEditing({})} data-testid={`new-${entityKey}`}>＋ Nuovo/a</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {message && <p className="error" role="alert">{message}</p>}
      {info && <p className="info" data-testid={`export-info-${entityKey}`}>{info}</p>}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {columns.map((f) => <th key={f.name} className={isNumeric(f) ? 'num' : undefined}>{f.label}</th>)}
              {extraColumns.map((c) => <th key={c.key} className="num">{c.label}</th>)}
              <th className="actions" />
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((row) => (
              <tr
                key={String(row.id)}
                className={[onRowClick ? 'clickable' : '', selectedId === row.id ? 'selected' : ''].join(' ')}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((f) => {
                  const content = cell(f, row);
                  return isNumeric(f)
                    ? <td key={f.name} className="num">{content}</td>
                    : <td key={f.name} className="text" title={typeof content === 'string' ? content : undefined}>{content}</td>;
                })}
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
        </table>
      </div>
      {total !== null && rows && rows.length > 0 && <div className="table-total">Totale: {formatNumber(total)}</div>}
      {editing && (
        <EntityFormModal meta={meta} lookups={lookups} initial={editing.row} onSave={save} onCancel={() => setEditing(null)} />
      )}
    </section>
  );
}
