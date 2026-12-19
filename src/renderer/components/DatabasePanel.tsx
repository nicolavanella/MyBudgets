import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../lib/api';
import { useAsync } from '../lib/useAsync';

/** Parola da digitare per confermare il Reset (deve coincidere con `RESET_CONFIRMATION` del processo principale). */
const CONFIRM_WORD = 'RESET';

/**
 * Impostazioni → Database (solo amministratori): l'elenco di tutte le tabelle con il numero di righe e il pulsante
 * «Reset», che ricrea il database da zero. Il Reset cancella TUTTO, utenti compresi: prima si salva una copia del file
 * e serve digitare RESET. Finito, nessun utente è più connesso e l'app riparte dalla registrazione.
 */
export function DatabasePanel({ dataVersion, onDataChanged }: { dataVersion: number; onDataChanged: () => void }) {
  const [version, setVersion] = useState(0);
  const tables = useAsync(() => api.getDatabaseOverview(), [dataVersion, version]);
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const total = (tables.data ?? []).reduce((a, t) => a + t.rows, 0);

  async function reset(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.resetDatabase(word);
      setOpen(false);
      setWord('');
      setVersion((v) => v + 1);
      onDataChanged(); // l'utente connesso non esiste più: si torna alla registrazione
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" data-testid="database-panel">
      <div className="card-head">
        <h3>Tabelle del database</h3>
        <div className="buttons"><button className="danger" data-testid="db-reset" onClick={() => { setError(null); setWord(''); setOpen(true); }}>Reset</button></div>
      </div>
      <p className="muted">
        Tutte le tabelle con il numero di elementi. «Reset» ricrea il database da zero: cancella tutti i dati e tutti gli utenti.
      </p>
      {tables.error && <p className="error" role="alert">{tables.error}</p>}
      <div className="table-scroll">
        <table data-testid="db-tables">
          <thead><tr><th>Tabella</th><th className="num">Elementi</th></tr></thead>
          <tbody>
            {(tables.data ?? []).map((t) => (
              <tr key={t.table} data-testid="db-table-row" data-table={t.table}>
                <td className="text"><code>{t.table}</code></td>
                <td className="num" data-testid={`db-rows-${t.table}`}>{t.rows.toLocaleString('it-IT')}</td>
              </tr>
            ))}
          </tbody>
          {tables.data && (
            <tfoot><tr><td className="text"><b>Totale ({tables.data.length} tabelle)</b></td><td className="num" data-testid="db-total"><b>{total.toLocaleString('it-IT')}</b></td></tr></tfoot>
          )}
        </table>
      </div>

      {open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={reset} data-testid="db-reset-dialog">
            <h3>Reset del database</h3>
            <p className="warning">
              Stai per <b>cancellare tutti i dati e tutti gli utenti</b> e ricreare il database da zero. L'app ripartirà dalla registrazione.
              Prima viene salvata una copia del file del database nella stessa cartella.
            </p>
            <label className="auth-field">
              <span>Per confermare scrivi {CONFIRM_WORD}</span>
              <input autoFocus aria-label="Parola di conferma" data-testid="db-reset-confirm" value={word} autoComplete="off" onChange={(e) => setWord(e.target.value)} />
            </label>
            {error && <p className="error" role="alert" data-testid="db-reset-error">{error}</p>}
            <div className="modal-actions">
              <button type="button" onClick={() => setOpen(false)} disabled={busy} data-testid="db-reset-cancel">Annulla</button>
              <button type="submit" className="danger" disabled={busy || word !== CONFIRM_WORD} data-testid="db-reset-run">Ricrea il database</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
