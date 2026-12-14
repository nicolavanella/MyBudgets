import { useMemo, useState, type FormEvent } from 'react';
import type { EtfInstrument, EtfOperation, EtfOperationInput } from '../../shared/types';
import { formatMoney, todayIso } from '../lib/format';

interface Props {
  /** Operazione da modificare; assente = nuova. */
  initial?: EtfOperation;
  instruments: EtfInstrument[];
  brokers: string[];
  onSave: (input: EtfOperationInput) => Promise<void>;
  onCancel: () => void;
}

const num = (v: string) => Number(v.trim().replace(',', '.'));

/**
 * Form di una operazione ETF. Subtotale e totale sono ANTEPRIME (stessa formula del server, che li ricalcola):
 * subtotale = prezzo × quantità; totale = subtotale + commissione (acquisto) oppure − commissione (vendita, netto incassato).
 */
export function EtfOperationForm({ initial, instruments, brokers, onSave, onCancel }: Props) {
  const [v, setV] = useState({
    data_operazione: initial?.data_operazione ?? todayIso(),
    operazione: initial?.operazione ?? 'ACQUISTO',
    broker: initial?.broker ?? 'DEGIRO',
    isin: initial?.isin ?? '',
    titolo: initial?.titolo ?? '',
    prezzo: initial ? String(initial.prezzo) : '',
    quantita: initial ? String(initial.quantita) : '',
    commissione: initial ? String(initial.commissione ?? 0) : '1.00',
    cambio: initial?.cambio != null ? String(initial.cambio) : '',
    tags: initial?.tags ?? '',
  });
  const [titoloTouched, setTitoloTouched] = useState(Boolean(initial));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (value: string) => { setV((s) => ({ ...s, [k]: value })); setError(null); };

  /** Digitando un ISIN già noto si propongono strumento e broker dell'ultima operazione (solo se non già scritti a mano). */
  const onIsin = (raw: string) => {
    const isin = raw.toUpperCase();
    const known = instruments.find((i) => i.isin === isin);
    setV((s) => ({ ...s, isin, titolo: known && !titoloTouched ? known.titolo : s.titolo, broker: known && !initial && s.broker === 'DEGIRO' ? known.broker : s.broker }));
    setError(null);
  };

  const preview = useMemo(() => {
    const price = num(v.prezzo);
    const qty = num(v.quantita);
    const fee = v.commissione.trim() === '' ? 0 : num(v.commissione);
    if (!Number.isFinite(price) || !Number.isFinite(qty) || !Number.isFinite(fee) || price <= 0 || qty <= 0) return null;
    const sub = Math.round((price * qty + Number.EPSILON) * 100) / 100;
    const total = Math.round(((v.operazione === 'VENDITA' ? sub - fee : sub + fee) + Number.EPSILON) * 100) / 100;
    return { sub, total };
  }, [v.prezzo, v.quantita, v.commissione, v.operazione]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...v, cambio: v.cambio.trim() === '' ? null : v.cambio, tags: v.tags.trim() === '' ? null : v.tags });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal" onSubmit={submit} data-testid="etf-form" noValidate>
        <h3>{initial ? 'Modifica operazione ETF' : 'Nuova operazione ETF'}</h3>
        <div className="form-grid">
          <label><span>Data *</span>
            <input type="date" aria-label="Data" data-testid="etf-date" value={v.data_operazione} onChange={(e) => set('data_operazione')(e.target.value)} />
          </label>
          <label><span>Operazione *</span>
            <select aria-label="Operazione" data-testid="etf-type" value={v.operazione} onChange={(e) => set('operazione')(e.target.value)}>
              <option value="ACQUISTO">Acquisto</option>
              <option value="VENDITA">Vendita</option>
            </select>
          </label>
          <label><span>ISIN *</span>
            <input aria-label="ISIN" data-testid="etf-isin" list="etf-isin-list" maxLength={12} value={v.isin} placeholder="IE00B4L5Y983" onChange={(e) => onIsin(e.target.value)} />
            <datalist id="etf-isin-list">{instruments.map((i) => <option key={i.isin} value={i.isin}>{i.titolo}</option>)}</datalist>
          </label>
          <label><span>Strumento *</span>
            <input aria-label="Strumento" data-testid="etf-titolo" maxLength={255} value={v.titolo} onChange={(e) => { setTitoloTouched(true); set('titolo')(e.target.value); }} />
          </label>
          <label><span>Broker</span>
            <input aria-label="Broker" data-testid="etf-broker" list="etf-broker-list" maxLength={50} value={v.broker} onChange={(e) => set('broker')(e.target.value)} />
            <datalist id="etf-broker-list">{[...new Set(['DEGIRO', ...brokers])].map((b) => <option key={b} value={b} />)}</datalist>
          </label>
          <label><span>Tag</span>
            <input aria-label="Tag" data-testid="etf-tags" maxLength={255} value={v.tags} onChange={(e) => set('tags')(e.target.value)} />
          </label>
          <label><span>Prezzo *</span>
            <input type="number" step="any" min="0" aria-label="Prezzo" data-testid="etf-price" value={v.prezzo} onChange={(e) => set('prezzo')(e.target.value)} />
          </label>
          <label><span>Quantità *</span>
            <input type="number" step="any" min="0" aria-label="Quantità" data-testid="etf-qty" value={v.quantita} onChange={(e) => set('quantita')(e.target.value)} />
          </label>
          <label><span>Commissione</span>
            <input type="number" step="0.01" min="0" aria-label="Commissione" data-testid="etf-fee" value={v.commissione} onChange={(e) => set('commissione')(e.target.value)} />
          </label>
          <label><span>Cambio (facoltativo)</span>
            <input type="number" step="any" min="0" aria-label="Cambio" data-testid="etf-cambio" value={v.cambio} onChange={(e) => set('cambio')(e.target.value)} />
          </label>
          <div className="auth-field"><span className="muted">Subtotale</span><div data-testid="etf-subtotal">{preview ? formatMoney(preview.sub) : '—'}</div></div>
          <div className="auth-field">
            <span className="muted">Totale {v.operazione === 'VENDITA' ? '(netto incassato)' : '(con commissione)'}</span>
            <div data-testid="etf-total"><b>{preview ? formatMoney(preview.total) : '—'}</b></div>
          </div>
        </div>
        {error && <p className="error" role="alert" data-testid="etf-form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={busy}>Annulla</button>
          <button type="submit" className="primary" disabled={busy} data-testid="etf-save">Salva</button>
        </div>
      </form>
    </div>
  );
}
