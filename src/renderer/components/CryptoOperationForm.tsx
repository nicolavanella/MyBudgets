import { useMemo, useState, type FormEvent } from 'react';
import type { CryptoAsset, CryptoOperation, CryptoOperationInput } from '../../shared/types';
import { formatMoney, todayIso } from '../lib/format';

interface Props {
  /** Operazione da modificare; assente = nuova. */
  initial?: CryptoOperation;
  assets: CryptoAsset[];
  platforms: string[];
  onSave: (input: CryptoOperationInput) => Promise<void>;
  onCancel: () => void;
}

const num = (v: string) => Number(v.trim().replace(',', '.'));

/**
 * Form di una operazione crypto. Subtotale e totale sono ANTEPRIME (stessa formula del server, che li ricalcola):
 * subtotale = prezzo × quantità; totale = subtotale + commissione (acquisto) oppure − commissione (vendita, netto incassato).
 */
export function CryptoOperationForm({ initial, assets, platforms, onSave, onCancel }: Props) {
  const [v, setV] = useState({
    date: initial?.date ?? todayIso(),
    operation: initial?.operation ?? 'BUY',
    platform: initial?.platform ?? '',
    symbol: initial?.symbol ?? '',
    name: initial?.name ?? '',
    price: initial ? String(initial.price) : '',
    quantity: initial ? String(initial.quantity) : '',
    fee: initial ? String(initial.fee ?? 0) : '0',
    tags: initial?.tags ?? '',
  });
  const [nameTouched, setNameTouched] = useState(Boolean(initial));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (value: string) => { setV((s) => ({ ...s, [k]: value })); setError(null); };

  /** Digitando un simbolo già noto si propongono nome e piattaforma dell'ultima operazione (solo se non già scritti a mano). */
  const onSymbol = (raw: string) => {
    const symbol = raw.toUpperCase();
    const known = assets.find((a) => a.symbol === symbol);
    setV((s) => ({ ...s, symbol, name: known && !nameTouched ? known.name : s.name, platform: known && !initial && s.platform === '' ? known.platform : s.platform }));
    setError(null);
  };

  const preview = useMemo(() => {
    const price = num(v.price);
    const qty = num(v.quantity);
    const fee = v.fee.trim() === '' ? 0 : num(v.fee);
    if (!Number.isFinite(price) || !Number.isFinite(qty) || !Number.isFinite(fee) || price <= 0 || qty <= 0) return null;
    const sub = Math.round((price * qty + Number.EPSILON) * 100) / 100;
    const total = Math.round(((v.operation === 'SELL' ? sub - fee : sub + fee) + Number.EPSILON) * 100) / 100;
    return { sub, total };
  }, [v.price, v.quantity, v.fee, v.operation]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...v, tags: v.tags.trim() === '' ? null : v.tags });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal" onSubmit={submit} data-testid="crypto-form" noValidate>
        <h3>{initial ? 'Modifica operazione crypto' : 'Nuova operazione crypto'}</h3>
        <div className="form-grid">
          <label><span>Data *</span>
            <input type="date" aria-label="Data" data-testid="crypto-date" value={v.date} onChange={(e) => set('date')(e.target.value)} />
          </label>
          <label><span>Operazione *</span>
            <select aria-label="Operazione" data-testid="crypto-type" value={v.operation} onChange={(e) => set('operation')(e.target.value)}>
              <option value="BUY">Acquisto</option>
              <option value="SELL">Vendita</option>
            </select>
          </label>
          <label><span>Simbolo *</span>
            <input aria-label="Simbolo" data-testid="crypto-symbol" list="crypto-symbol-list" maxLength={20} value={v.symbol} placeholder="BTC" onChange={(e) => onSymbol(e.target.value)} />
            <datalist id="crypto-symbol-list">{assets.map((a) => <option key={a.symbol} value={a.symbol}>{a.name}</option>)}</datalist>
          </label>
          <label><span>Nome *</span>
            <input aria-label="Nome" data-testid="crypto-name" maxLength={100} value={v.name} placeholder="Bitcoin" onChange={(e) => { setNameTouched(true); set('name')(e.target.value); }} />
          </label>
          <label><span>Piattaforma</span>
            <input aria-label="Piattaforma" data-testid="crypto-platform" list="crypto-platform-list" maxLength={50} value={v.platform} placeholder="Exchange o wallet" onChange={(e) => set('platform')(e.target.value)} />
            <datalist id="crypto-platform-list">{platforms.map((p) => <option key={p} value={p} />)}</datalist>
          </label>
          <label><span>Tag</span>
            <input aria-label="Tag" data-testid="crypto-tags" maxLength={255} value={v.tags} onChange={(e) => set('tags')(e.target.value)} />
          </label>
          <label><span>Prezzo (€) *</span>
            <input type="number" step="any" min="0" aria-label="Prezzo" data-testid="crypto-price" value={v.price} onChange={(e) => set('price')(e.target.value)} />
          </label>
          <label><span>Quantità *</span>
            <input type="number" step="any" min="0" aria-label="Quantità" data-testid="crypto-qty" value={v.quantity} onChange={(e) => set('quantity')(e.target.value)} />
          </label>
          <label><span>Commissione (€)</span>
            <input type="number" step="0.01" min="0" aria-label="Commissione" data-testid="crypto-fee" value={v.fee} onChange={(e) => set('fee')(e.target.value)} />
          </label>
          <div className="auth-field"><span className="muted">Subtotale</span><div data-testid="crypto-subtotal">{preview ? formatMoney(preview.sub) : '—'}</div></div>
          <div className="auth-field">
            <span className="muted">Totale {v.operation === 'SELL' ? '(netto incassato)' : '(con commissione)'}</span>
            <div data-testid="crypto-total"><b>{preview ? formatMoney(preview.total) : '—'}</b></div>
          </div>
        </div>
        {error && <p className="error" role="alert" data-testid="crypto-form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={busy}>Annulla</button>
          <button type="submit" className="primary" disabled={busy} data-testid="crypto-save">Salva</button>
        </div>
      </form>
    </div>
  );
}
