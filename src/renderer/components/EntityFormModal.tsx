import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { categoryAllowed, CATEGORY_TYPE_LABELS, type CategoryType } from '../../shared/categoryTypes';
import type { EntityMeta, FieldMeta } from '../../shared/entities';
import type { EntrySuggestions, Lookups, Row } from '../../shared/types';
import { normalizeText } from '../../shared/text';
import { api } from '../lib/api';
import type { SuggestionOption } from '../lib/autocomplete';
import { todayIso } from '../lib/format';
import { AutocompleteInput } from './AutocompleteInput';

interface Props {
  meta: EntityMeta;
  lookups: Lookups;
  /** Riga da modificare; assente = nuovo inserimento. */
  initial?: Row;
  onSave: (data: Row) => Promise<void>;
  onCancel: () => void;
}

/** Valore iniziale di un campo (da riga esistente, default dei metadati o oggi per le date obbligatorie). */
/** Colonna «usato per» del conto, per ciascun tipo di voce: nei form «Nuova …» compaiono solo i conti abilitati. */
const USE_FLAG: Partial<Record<string, 'useForExpense' | 'useForIncome' | 'useForSaving' | 'useForInvestment'>> = {
  expense: 'useForExpense', income: 'useForIncome', saving: 'useForSaving', investment: 'useForInvestment',
};
const USE_LABEL: Record<string, string> = { expense: 'le spese', income: 'le entrate', saving: 'i risparmi', investment: 'gli investimenti' };

/** Tipologie del conto: per ognuna il menu a tre stati (Non usato / Usato / Predefinito) agisce su due campi. */
const ACCOUNT_TYPES = [
  { label: 'Entrate', use: 'useForIncome', def: 'isDefaultIncome' },
  { label: 'Spese', use: 'useForExpense', def: 'isDefaultExpense' },
  { label: 'Risparmi', use: 'useForSaving', def: 'isDefaultSaving' },
  { label: 'Investimenti', use: 'useForInvestment', def: 'isDefaultInvestment' },
] as const;
const ACCOUNT_TYPE_FIELDS: string[] = ACCOUNT_TYPES.flatMap((t) => [t.use, t.def]);
const truthy = (v: unknown) => v === true || Number(v) === 1;

/** Flag del conto che indica il predefinito per ciascun tipo di voce. */
const DEFAULT_ACCOUNT_FLAG: Partial<Record<string, 'isDefaultExpense' | 'isDefaultIncome' | 'isDefaultSaving' | 'isDefaultInvestment'>> = {
  expense: 'isDefaultExpense', income: 'isDefaultIncome', saving: 'isDefaultSaving', investment: 'isDefaultInvestment',
} as const;

function initialValue(field: FieldMeta, initial?: Row, defaultAccountId?: number): unknown {
  if (initial) return initial[field.name] ?? '';
  if (field.lookup === 'account' && defaultAccountId !== undefined) return defaultAccountId;
  if (field.default !== undefined && field.default !== null) return field.default;
  if (field.type === 'date' && field.required) return todayIso();
  return field.type === 'bool' ? false : '';
}

/** Form generato dai metadati dell'entità: stesso componente per tutte le anagrafiche e i movimenti. */
export function EntityFormModal({ meta, lookups, initial, onSave, onCancel }: Props) {
  // Conto predefinito nei nuovi inserimenti (Spese, Entrate, Risparmi, Investimenti); completamento automatico solo in Spese ed Entrate.
  const kind = meta.key === 'expense' || meta.key === 'income' ? meta.key : null;
  // Nei form delle voci il menu Conto mostra solo i conti della tipologia (più quello già scelto, in modifica).
  const useFlag = USE_FLAG[meta.key];
  const currentAccountId = initial ? Number(initial.accountID) : undefined;
  const typedAccounts = useFlag ? lookups.accounts.filter((a) => Number(a[useFlag]) === 1 || a.id === currentAccountId) : lookups.accounts;
  const formLookups: Lookups = useFlag ? { ...lookups, accounts: typedAccounts } : lookups;
  const defaultFlag = DEFAULT_ACCOUNT_FLAG[meta.key];
  const defaultAccountId = defaultFlag ? typedAccounts.find((a) => Number(a[defaultFlag]) === 1)?.id : undefined;

  const [values, setValues] = useState<Row>(() =>
    Object.fromEntries(meta.fields.map((f) => [f.name, initialValue(f, initial, defaultAccountId)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [suggestions, setSuggestions] = useState<EntrySuggestions | null>(null);
  /** Campi di categoria/descrizione proposti in automatico (per l'avviso sotto il form). */
  const [proposed, setProposed] = useState(false);
  /** Campi scelti dall'utente a mano: i suggerimenti automatici non li sovrascrivono. */
  const touched = useRef(new Set<string>());

  useEffect(() => {
    if (!kind) return;
    let cancelled = false;
    api.getEntrySuggestions(kind).then((s) => { if (!cancelled) setSuggestions(s); }).catch(() => undefined); // i suggerimenti sono un di più
    return () => { cancelled = true; };
  }, [kind]);

  const set = (name: string, value: unknown) => setValues((v) => ({ ...v, [name]: value }));
  /** Modifica fatta dall'utente su un campo (descrizione, categoria): da qui in poi non si sovrascrive. */
  const setByUser = (name: string, value: unknown) => { touched.current.add(name); if (name === 'categoryID') setProposed(false); set(name, value); };

  const byName = useMemo(() => new Map((suggestions?.names ?? []).map((n) => [normalizeText(n.name), n])), [suggestions]);

  /**
   * Scrivendo (o scegliendo) un nome già usato, nei NUOVI inserimenti si propongono la categoria più usata con quel nome
   * e la descrizione dell'ultima voce, ma solo nei campi che l'utente non ha già scelto e se la categoria è adatta al tipo.
   */
  function onNameChange(name: string) {
    set('name', name);
    if (initial || !kind) return;
    const match = byName.get(normalizeText(name));
    if (!match) return;
    let any = false;
    if (match.categoryID !== null && !touched.current.has('categoryID')) {
      const category = lookups.categories.find((c) => c.id === match.categoryID);
      if (category && categoryAllowed(meta.categoryType, category.groupType)) { set('categoryID', match.categoryID); any = true; }
    }
    if (match.description && !touched.current.has('description')) { set('description', match.description); any = true; }
    if (any) setProposed(true);
  }

  const nameOptions: SuggestionOption[] = useMemo(
    () => (suggestions?.names ?? []).map((n) => ({ value: n.name, hint: n.description || undefined })),
    [suggestions],
  );
  // Descrizioni: prima quelle usate con lo stesso nome già scritto.
  const currentName = normalizeText(values.name);
  const descriptionOptions: SuggestionOption[] = useMemo(() => {
    const all = suggestions?.descriptions ?? [];
    const same = all.filter((d) => normalizeText(d.name) === currentName);
    const others = all.filter((d) => normalizeText(d.name) !== currentName);
    return [...same, ...others].map((d) => ({ value: d.text, hint: d.name }));
  }, [suggestions, currentName]);

  /** Campo con completamento (solo Nome e Descrizione di Spese ed Entrate). */
  function autocompleteFor(f: FieldMeta): ReactNode {
    if (!kind) return null;
    if (f.name === 'name') {
      return <AutocompleteInput name={f.name} label={f.label} value={String(values.name ?? '')} onChange={onNameChange} options={nameOptions} maxLength={f.maxLength} testId="field-name" />;
    }
    if (f.name === 'description') {
      return <AutocompleteInput name={f.name} label={f.label} value={String(values.description ?? '')} onChange={(v) => setByUser('description', v)} options={descriptionOptions} multiline testId="field-description" />;
    }
    return null;
  }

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
  let noTypedAccount: string | null = null;
  for (const f of meta.fields) {
    if (f.type !== 'select' || !f.required) continue;
    if (f.lookup === 'account' && lookups.accounts.length === 0) missing.push('un conto');
    else if (f.lookup === 'account' && typedAccounts.length === 0) {
      noTypedAccount = `Nessun conto è usato per ${USE_LABEL[meta.key]}: in Conti imposta la tipologia di almeno un conto.`;
    }
    if (f.lookup === 'category') {
      const usable = lookups.categories.filter((c) => categoryAllowed(meta.categoryType, c.groupType));
      if (usable.length === 0) {
        missing.push(meta.categoryType ? `una categoria di tipo «${CATEGORY_TYPE_LABELS[meta.categoryType]}»` : 'una categoria');
      }
    }
    if (f.lookup === 'categorygroup' && lookups.categoryGroups.length === 0) missing.push('un gruppo di categorie');
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal" onSubmit={submit} data-testid="entity-form">
        <h3>{initial ? `Modifica ${meta.label.toLowerCase()}` : `Nuovo/a ${meta.label.toLowerCase()}`}</h3>
        {missing.length > 0 && (
          <p className="warning">Prima di continuare crea {[...new Set(missing)].join(' e ')} (sezione Anagrafiche / Conti).</p>
        )}
        {noTypedAccount && <p className="warning" data-testid="no-typed-account">{noTypedAccount}</p>}
        <div className="form-grid">
          {meta.fields.filter((f) => !(meta.key === 'account' && ACCOUNT_TYPE_FIELDS.includes(f.name))).map((f) => (
            f.type === 'bool' ? (
              // Casella di spunta: etichetta a destra, allineata a sinistra con gli altri campi e centrata sulla riga
              <label key={f.name} className="check">
                <FieldInput field={f} lookups={formLookups} categoryType={meta.categoryType} current={initial?.[f.name]} value={values[f.name]} onChange={(v) => set(f.name, v)} />
                <span>{f.label}</span>
              </label>
            ) : (
              <label key={f.name} className={f.type === 'textarea' ? 'wide' : undefined}>
                <span>{f.label}{f.required ? ' *' : ''}</span>
                {autocompleteFor(f) ?? (
                  <FieldInput field={f} lookups={formLookups} categoryType={meta.categoryType} current={initial?.[f.name]} value={values[f.name]} onChange={(v) => setByUser(f.name, v)} />
                )}
              </label>
            )
          ))}
          {meta.key === 'account' && (
            <fieldset className="account-types wide" data-testid="account-types">
              <legend>Tipologia</legend>
              <p className="muted">Per quali voci il conto compare nel menu «Conto» e quale è preselezionato nelle nuove voci.</p>
              {ACCOUNT_TYPES.map((t) => {
                const state = truthy(values[t.def]) ? 'default' : truthy(values[t.use]) ? 'used' : 'unused';
                return (
                  <label key={t.use} className="account-type-row">
                    <span>{t.label}</span>
                    <select
                      aria-label={`Tipologia ${t.label}`}
                      data-testid={`account-type-${t.use}`}
                      value={state}
                      onChange={(e) => setValues((v) => ({ ...v, [t.use]: e.target.value !== 'unused', [t.def]: e.target.value === 'default' }))}
                    >
                      <option value="unused">Non usato</option>
                      <option value="used">Usato</option>
                      <option value="default">Predefinito</option>
                    </select>
                  </label>
                );
              })}
            </fieldset>
          )}
        </div>
        {proposed && !initial && (
          <p className="suggest-note" data-testid="suggest-note">Categoria e/o descrizione proposte dalle voci precedenti con lo stesso nome: puoi modificarle.</p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={saving}>Annulla</button>
          <button type="submit" className="primary" disabled={saving}>Salva</button>
        </div>
      </form>
    </div>
  );
}

function FieldInput({ field, lookups, categoryType, current, value, onChange }: {
  field: FieldMeta; lookups: Lookups; categoryType?: CategoryType; current?: unknown; value: unknown; onChange: (v: unknown) => void;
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
          {options(field, lookups, categoryType, current).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    default:
      return <input {...common} type="text" maxLength={field.maxLength} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
  }
}

/**
 * Opzioni di un menu. Le categorie sono filtrate per tipo (nelle Spese solo
 * quelle di gruppi «Spesa» o Generici, ecc.); la categoria già assegnata al
 * record in modifica resta sempre disponibile, anche se di un altro tipo
 * (dati storici), per non perderla salvando.
 */
function options(field: FieldMeta, l: Lookups, categoryType?: CategoryType, current?: unknown): { value: string | number; label: string }[] {
  if (field.options) return field.options;
  switch (field.lookup) {
    case 'account': return l.accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }));
    case 'category':
      return l.categories
        .filter((c) => categoryAllowed(categoryType, c.groupType) || String(c.id) === String(current ?? ''))
        .map((c) => ({
          value: c.id,
          label: `${c.groupName} › ${c.name}${categoryAllowed(categoryType, c.groupType) ? '' : ' (altro tipo)'}`,
        }));
    case 'categorygroup': return l.categoryGroups.map((g) => ({ value: g.id, label: `${g.name} (${CATEGORY_TYPE_LABELS[g.type]})` }));
    case 'payer': return l.payers.map((p) => ({ value: p.id, label: p.name }));
    case 'currency': return l.currencies.map((c) => ({ value: c.code, label: `${c.code} – ${c.name}` }));
    default: return [];
  }
}
