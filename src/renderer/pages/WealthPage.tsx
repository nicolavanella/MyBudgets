import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { WealthRow } from '../../shared/types';
import { SortableTh } from '../components/SortableTh';
import { api, errorMessage } from '../lib/api';
import { formatMoney, formatNumber } from '../lib/format';
import { sortRows } from '../lib/sort';
import { useAsync } from '../lib/useAsync';
import { useSort } from '../lib/useSort';

const COMPONENTS = ['Cash', 'Risparmi', 'Investimenti', 'Crypto', 'Extra'] as const;
const CRYPTO_INDEX = COMPONENTS.indexOf('Crypto');

export function WealthPage() {
  const { data, error, reload } = useAsync(() => api.listWealth(), []);
  const [year, setYear] = useState(new Date().getFullYear());
  const [parts, setParts] = useState<string[]>(COMPONENTS.map(() => ''));
  const [totalOverride, setTotalOverride] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<WealthRow | null>(null);
  const { sort, toggle } = useSort();
  const rows = useMemo(() => sortRows(data ?? [], sort, (r, key) => Number(r[key as keyof WealthRow])), [data, sort]);

  // Valore attuale delle crypto (sezione Crypto): precompila il campo Crypto una sola volta, se è ancora vuoto.
  const crypto = useAsync(() => api.getCryptoOverview(), []);
  const cryptoValue = crypto.data?.recap.value ?? 0;
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !crypto.data) return;
    prefilled.current = true;
    if (cryptoValue > 0) {
      setTotalOverride(null);
      setParts((p) => (p[CRYPTO_INDEX] === '' ? p.map((v, j) => (j === CRYPTO_INDEX ? cryptoValue.toFixed(2) : v)) : p));
    }
  }, [crypto.data, cryptoValue]);
  const fillCrypto = () => {
    setTotalOverride(null);
    setParts((p) => p.map((v, j) => (j === CRYPTO_INDEX ? cryptoValue.toFixed(2) : v)));
  };

  const sum = parts.reduce((a, p) => a + (parseFloat(p) || 0), 0);
  const total = totalOverride ?? sum.toFixed(2);
  const totalNum = parseFloat(total) || 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api.saveWealthSnapshot(year, totalNum);
      setMessage(null);
      reload();
    } catch (err) { setMessage(errorMessage(err)); }
  }

  async function remove(row: WealthRow) {
    if (!window.confirm(`Eliminare il patrimonio del ${row.year}?`)) return;
    try { await api.deleteWealth(row.year); reload(); } catch (err) { setMessage(errorMessage(err)); }
  }

  return (
    <div>
      <h2>Patrimonio</h2>
      <section className="card">
        <form onSubmit={save} className="wealth-form">
          <label>Anno <input aria-label="Anno" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} /></label>
          {COMPONENTS.map((label, i) => (
            <label key={label}>
              {label}
              <input aria-label={label} type="number" step="0.01" value={parts[i]}
                onChange={(e) => { setTotalOverride(null); setParts((p) => p.map((v, j) => (j === i ? e.target.value : v))); }} />
              <span className="muted">{totalNum > 0 ? formatNumber(((parseFloat(parts[i]) || 0) / totalNum) * 100) : '0,00'}%</span>
              {i === CRYPTO_INDEX && cryptoValue > 0 && (
                <small className="muted" data-testid="wealth-crypto-hint">
                  Valore attuale della sezione Crypto: {formatMoney(cryptoValue)}{' '}
                  <button type="button" className="link-button" data-testid="wealth-crypto-fill" onClick={fillCrypto}>Usa questo valore</button>
                </small>
              )}
            </label>
          ))}
          <label>
            Totale
            <input aria-label="Totale" type="number" step="0.01" value={total} onChange={(e) => setTotalOverride(e.target.value)} />
          </label>
          <button type="submit" className="primary">Salva</button>
        </form>
        {message && <p className="error" role="alert">{message}</p>}
      </section>

      <section className="card">
        {error && <p className="error">{error}</p>}
        <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <SortableTh label="Anno" sortKey="year" sort={sort} onSort={toggle} />
              <SortableTh label="Movimentato" sortKey="moved_money" sort={sort} onSort={toggle} numeric />
              <SortableTh label="Importo" sortKey="amount" sort={sort} onSort={toggle} numeric />
              <SortableTh label="Min" sortKey="min_amount" sort={sort} onSort={toggle} numeric />
              <SortableTh label="Max" sortKey="max_amount" sort={sort} onSort={toggle} numeric />
              <th className="actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.year}>
                <td>{r.year}</td>
                <td className="num">{formatNumber(r.moved_money)}</td>
                <td className="num">{formatNumber(r.amount)}</td>
                <td className="num">{formatNumber(r.min_amount)}</td>
                <td className="num">{formatNumber(r.max_amount)}</td>
                <td className="actions">
                  <button aria-label="Modifica" title="Modifica" onClick={() => setEditing(r)}>✎</button>
                  <button aria-label="Elimina" title="Elimina" className="danger" onClick={() => remove(r)}>🗑</button>
                </td>
              </tr>
            ))}
            {data && data.length === 0 && <tr><td colSpan={6} className="empty">Nessun dato</td></tr>}
          </tbody>
        </table>
        </div>
      </section>
      {editing && <WealthEditModal row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

function WealthEditModal({ row, onClose, onSaved }: { row: WealthRow; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({
    amount: String(row.amount), min_amount: String(row.min_amount), max_amount: String(row.max_amount), moved_money: String(row.moved_money ?? 0),
  });
  const [error, setError] = useState<string | null>(null);
  const fields: [keyof typeof v, string][] = [
    ['amount', 'Importo'], ['min_amount', 'Minimo'], ['max_amount', 'Massimo'], ['moved_money', 'Denaro movimentato'],
  ];

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api.updateWealth(row.year, {
        amount: Number(v.amount), min_amount: Number(v.min_amount), max_amount: Number(v.max_amount), moved_money: Number(v.moved_money),
      });
      onSaved();
    } catch (err) { setError(errorMessage(err)); }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal" onSubmit={submit}>
        <h3>Modifica patrimonio {row.year}</h3>
        <div className="form-grid">
          {fields.map(([k, label]) => (
            <label key={k}><span>{label}</span>
              <input aria-label={label} type="number" step="0.01" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
            </label>
          ))}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Annulla</button>
          <button type="submit" className="primary">Salva</button>
        </div>
      </form>
    </div>
  );
}
