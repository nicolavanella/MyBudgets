import { useState, type FormEvent } from 'react';
import type { EntityMeta, FieldMeta } from '../../shared/entities';
import type { Lookups, Row } from '../../shared/types';
import { todayIso } from '../lib/format';

interface Props {
  meta: EntityMeta;
  lookups: Lookups;
  /** Riga da modificare; assente = nuovo inserimento. */
  initial?: Row;
  onSave: (data: Row) => Promise<void>;
  onCancel: () => void;
}

/** Valore iniziale di un campo (da riga esistente, default dei metadati o oggi per le date obbligatorie). */
function initialValue(field: FieldMeta, initial?: Row): unknown {
  if (initial) return initial[field.name] ?? '';
  if (field.default !== undefined && field.default !== null) return field.default;
  if (field.type === 'date' && field.required) return todayIso();
  return field.type === 'bool' ? false : '';
}

/** Form generato dai metadati dell'entità: stesso componente per tutte le anagrafiche e i movimenti. */
export function EntityFormModal({ meta, lookups, initial, onSave, onCancel }: Props) {
  const [values, setValues] = useState<Row>(() =>
    Object.fromEntries(meta.fields.map((f) => [f.name, initialValue(f, initial)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (name: string, value: unknown) => setValues((v) => ({ ...v, [name]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave(values);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  // Segnala subito le anagrafiche mancanti che renderebbero il form inutilizzabile.
  const missing: string[] = [];
  for (const f of meta.fields) {
    if (f.type !== 'select' || !f.required) continue;
    if (f.lookup === 'account' && lookups.accounts.length === 0) missing.push('un conto');
    if (f.lookup === 'category' && lookups.categories.length === 0) missing.push('una categoria');
    if (f.lookup === 'categorygroup' && lookups.categoryGroups.length === 0) missing.push('un gruppo di categorie');
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal" onSubmit={submit} data-testid="entity-form">
        <h3>{initial ? `Modifica ${meta.label.toLowerCase()}` : `Nuovo/a ${meta.label.toLowerCase()}`}</h3>
        {missing.length > 0 && (
          <p className="warning">Prima di continuare crea {[...new Set(missing)].join(' e ')} (sezione Anagrafiche / Conti).</p>
        )}
        <div className="form-grid">
          {meta.fields.map((f) => (
            <label key={f.name} className={f.type === 'textarea' ? 'wide' : undefined}>
              <span>{f.label}{f.required ? ' *' : ''}</span>
              <FieldInput field={f} lookups={lookups} value={values[f.name]} onChange={(v) => set(f.name, v)} />
            </label>
          ))}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={saving}>Annulla</button>
          <button type="submit" className="primary" disabled={saving}>Salva</button>
        </div>
      </form>
    </div>
  );
}

function FieldInput({ field, lookups, value, onChange }: {
  field: FieldMeta; lookups: Lookups; value: unknown; onChange: (v: unknown) => void;
}) {
  const common = { name: field.name, 'aria-label': field.label };
  switch (field.type) {
    case 'textarea':
      return <textarea {...common} rows={2} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
    case 'number':
      return <input {...common} type="number" step="0.01" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
    case 'int':
      return <input {...common} type="number" step="1" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
    case 'date':
      return <input {...common} type="date" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
    case 'bool':
      return <input {...common} type="checkbox" checked={Boolean(Number(value) || value === true)} onChange={(e) => onChange(e.target.checked)} />;
    case 'select':
      return (
        <select {...common} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          {!field.required && <option value="">—</option>}
          {field.required && (value === '' || value === null) && <option value="">Seleziona…</option>}
          {options(field, lookups).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    default:
      return <input {...common} type="text" maxLength={field.maxLength} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
  }
}

function options(field: FieldMeta, l: Lookups): { value: string | number; label: string }[] {
  switch (field.lookup) {
    case 'account': return l.accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }));
    case 'category': return l.categories.map((c) => ({ value: c.id, label: `${c.groupName} › ${c.name}` }));
    case 'categorygroup': return l.categoryGroups.map((g) => ({ value: g.id, label: g.name }));
    case 'payer': return l.payers.map((p) => ({ value: p.id, label: p.name }));
    case 'currency': return l.currencies.map((c) => ({ value: c.code, label: `${c.code} – ${c.name}` }));
    default: return [];
  }
}
