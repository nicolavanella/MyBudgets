import { useState, type FormEvent } from 'react';
import type { CurrencyRow } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { useAsync } from '../lib/useAsync';

/**
 * Anagrafica delle valute (tabella `currency`, comune a tutti gli utenti): nuova valuta, modifica di nome e simbolo,
 * eliminazione (rifiutata se la valuta è in uso). Il codice si sceglie alla creazione e poi non si cambia.
 */
export function CurrencyManager({ onChanged }: { onChanged: () => void }) {
  const [version, setVersion] = useState(0);
  const rows = useAsync(() => api.listCurrencies(), [version]);
  const [editing, setEditing] = useState<{ row?: CurrencyRow } | null>(null);
  const [form, setForm] = useState({ code: '', name: '', symbol: '' });
  const [error, setError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  const open = (row?: CurrencyRow) => {
    setForm({ code: row?.code ?? '', name: row?.name ?? '', symbol: row?.symbol ?? '' });
    setError(null);
    setEditing({ row });
  };
  const changed = () => { setVersion((v) => v + 1); onChanged(); };

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      if (editing?.row) await api.updateCurrency(editing.row.code, { name: form.name, symbol: form.symbol });
      else await api.createCurrency(form);
      setEditing(null);
      changed();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function remove(row: CurrencyRow) {
    if (!window.confirm(`Eliminare la valuta ${row.code} (${row.name})?`)) return;
    try {
      await api.deleteCurrency(row.code);
      setPageError(null);
      changed();
    } catch (err) {
      setPageError(errorMessage(err));
    }
  }

  return (
    <section className="card" data-testid="manager-currency">
      <div className="card-head">
        <h3>Valute</h3>
        <div className="buttons"><button className="primary" data-testid="new-currency" onClick={() => open()}>＋ Nuova valuta</button></div>
      </div>
      {pageError && <p className="error" role="alert" data-testid="currency-error">{pageError}</p>}
      <div className="table-scroll">
        <table>
          <thead><tr><th>Codice</th><th>Nome</th><th>Simbolo</th><th className="num">In uso</th><th className="actions" /></tr></thead>
          <tbody>
            {(rows.data ?? []).map((r) => (
              <tr key={r.code} data-testid="currency-row" data-code={r.code}>
                <td className="text"><b>{r.code}</b></td>
                <td className="text">{r.name}</td>
                <td className="text">{r.symbol}</td>
                <td className="num" data-testid={`currency-use-${r.code}`}>{r.inUse}</td>
                <td className="actions">
                  <button title="Modifica" aria-label={`Modifica ${r.code}`} data-testid={`currency-edit-${r.code}`} onClick={() => open(r)}>✎</button>
                  <button title="Elimina" aria-label={`Elimina ${r.code}`} className="danger" data-testid={`currency-delete-${r.code}`} onClick={() => remove(r)}>🗑</button>
                </td>
              </tr>
            ))}
            {rows.data && rows.data.length === 0 && <tr><td colSpan={5} className="empty">Nessuna valuta</td></tr>}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={save} data-testid="currency-form">
            <h3>{editing.row ? `Modifica ${editing.row.code}` : 'Nuova valuta'}</h3>
            <div className="form-grid">
              <label><span>Codice *</span>
                <input aria-label="Codice" data-testid="currency-code" maxLength={3} value={form.code} disabled={Boolean(editing.row)} placeholder="EUR"
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
              </label>
              <label><span>Nome *</span>
                <input aria-label="Nome" data-testid="currency-name" maxLength={50} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label><span>Simbolo</span>
                <input aria-label="Simbolo" data-testid="currency-symbol" maxLength={10} value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value })} />
              </label>
            </div>
            {error && <p className="error" role="alert" data-testid="currency-form-error">{error}</p>}
            <div className="modal-actions">
              <button type="button" onClick={() => setEditing(null)}>Annulla</button>
              <button type="submit" className="primary" data-testid="currency-save">Salva</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
