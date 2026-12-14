import { useMemo, useState, type KeyboardEvent } from 'react';
import type { AnalysisResult, SavedQuery } from '../../shared/types';
import { api, errorMessage, files } from '../lib/api';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';

const EXAMPLE = 'SELECT name, amount, date FROM expense ORDER BY date DESC LIMIT 20';

/** Cella del risultato: NULL in corsivo, numeri a destra. */
const Cell = ({ value }: { value: string | number | null }) => (value === null ? <i className="muted">NULL</i> : <>{String(value)}</>);

/**
 * Sezione Analisi: una casella dove scrivere query SQL (SOLO lettura), sotto la tabella dei risultati e i
 * pulsanti per esportarli in CSV e per salvare/caricare le query. «Ctrl+Invio» esegue.
 * Le query vedono tutte le tabelle del database, anche i dati degli altri utenti (vedi SPEC F37).
 */
export function AnalysisPage() {
  const [sql, setSql] = useState(EXAMPLE);
  const [loadedName, setLoadedName] = useState('');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [sort, setSort] = useState<{ col: number; desc: boolean } | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [savedVersion, setSavedVersion] = useState(0);

  const schema = useAsync(() => api.getAnalysisSchema(), []);
  const saved = useAsync(() => (loadOpen ? api.listSavedQueries() : Promise.resolve([] as SavedQuery[])), [loadOpen, savedVersion]);

  async function run() {
    setRunning(true);
    setError(null);
    setInfo(null);
    try {
      setResult(await api.runAnalysisQuery(sql));
      setSort(null);
    } catch (err) {
      setResult(null);
      setError(errorMessage(err));
    } finally {
      setRunning(false);
    }
  }

  async function exportCsv() {
    setError(null);
    try {
      const res = await api.exportAnalysisCsv(sql);
      const done = await files.save(res.suggestedName, res.csv);
      setInfo(done ? `CSV salvato: ${res.count} ${res.count === 1 ? 'riga' : 'righe'}.` : null);
    } catch (err) {
      setInfo(null);
      setError(errorMessage(err));
    }
  }

  async function saveQuery() {
    setDialogError(null);
    try {
      const q = await api.saveQuery(saveName, sql);
      setLoadedName(q.name);
      setSaveOpen(false);
      setInfo(`Query «${q.name}» salvata.`);
      setError(null);
    } catch (err) {
      setDialogError(errorMessage(err));
    }
  }

  async function removeSaved(q: SavedQuery) {
    if (!window.confirm(`Eliminare la query «${q.name}»?`)) return;
    try {
      await api.deleteSavedQuery(q.id);
      if (loadedName === q.name) setLoadedName('');
      setSavedVersion((v) => v + 1);
    } catch (err) {
      setDialogError(errorMessage(err));
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void run(); }
  };

  const rows = useMemo(() => {
    if (!result || !sort) return result?.rows ?? [];
    const { col, desc } = sort;
    return [...result.rows].sort((a, b) => {
      const x = a[col];
      const y = b[col];
      if (x === y) return 0;
      if (x === null) return 1; // i NULL vanno sempre in fondo
      if (y === null) return -1;
      const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'it', { numeric: true });
      return desc ? -cmp : cmp;
    });
  }, [result, sort]);

  const toggleSort = (col: number) => setSort((s) => (s?.col !== col ? { col, desc: false } : s.desc ? null : { col, desc: true }));

  return (
    <div>
      <h2>Analisi</h2>
      <p className="muted">Scrivi una query SQL di sola lettura (SELECT o WITH). Attenzione: la query vede tutte le tabelle del database, compresi i dati degli altri utenti.</p>

      <section className="card">
        <textarea
          className="sql-box"
          aria-label="Query SQL"
          data-testid="analysis-sql"
          value={sql}
          rows={8}
          spellCheck={false}
          placeholder="SELECT …"
          onChange={(e) => setSql(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="buttons sql-actions">
          <button className="primary" onClick={run} disabled={running} data-testid="analysis-run">▶ Esegui</button>
          <button onClick={exportCsv} disabled={running} data-testid="analysis-export">⭳ Esporta CSV</button>
          <button onClick={() => { setSaveName(loadedName); setDialogError(null); setSaveOpen(true); }} data-testid="analysis-save">💾 Salva query</button>
          <button onClick={() => { setDialogError(null); setLoadOpen(true); }} data-testid="analysis-load">📂 Carica query</button>
          <span className="muted hint">Ctrl+Invio per eseguire</span>
        </div>
        {loadedName && <p className="muted" data-testid="analysis-loaded">Query: {loadedName}</p>}

        <details className="schema" data-testid="analysis-schema">
          <summary>Tabelle e colonne</summary>
          <div className="schema-grid">
            {(schema.data ?? []).map((t) => (
              <div key={t.name}>
                <b>{t.name}</b>
                <div className="muted">{t.columns.map((c) => c.name).join(', ')}</div>
              </div>
            ))}
          </div>
        </details>
      </section>

      {error && <p className="error" role="alert" data-testid="analysis-error">{error}</p>}
      {info && <p className="info" data-testid="analysis-info">{info}</p>}

      <section className="card" data-testid="analysis-results">
        <div className="card-head">
          <h3>Risultati</h3>
          {result && (
            <span className="muted" data-testid="analysis-count">
              {result.rows.length} {result.rows.length === 1 ? 'riga' : 'righe'} in {result.elapsedMs} ms
              {result.truncated && ` — mostrate solo le prime ${result.limit.toLocaleString('it-IT')}`}
            </span>
          )}
        </div>
        {!result && !error && <p className="empty" data-testid="analysis-placeholder">Esegui una query per vedere i risultati.</p>}
        {result && (
          <div className="table-scroll">
            <table data-testid="analysis-table">
              <thead>
                <tr>
                  {result.columns.map((c, i) => (
                    <th key={`${c}-${i}`} className="sortable" onClick={() => toggleSort(i)} aria-sort={sort?.col === i ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                      {c}{sort?.col === i ? (sort.desc ? ' ▼' : ' ▲') : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, r) => (
                  <tr key={r} data-testid="analysis-row">
                    {row.map((v, i) => <td key={i} className={typeof v === 'number' ? 'num' : 'text'}><Cell value={v} /></td>)}
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={Math.max(1, result.columns.length)} className="empty" data-testid="analysis-empty">Nessuna riga</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {saveOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" data-testid="analysis-save-dialog" onSubmit={(e) => { e.preventDefault(); void saveQuery(); }}>
            <h3>Salva query</h3>
            <label className="auth-field">
              <span>Nome</span>
              <input autoFocus aria-label="Nome della query" data-testid="analysis-save-name" maxLength={100} value={saveName} onChange={(e) => setSaveName(e.target.value)} />
            </label>
            <p className="muted">Se esiste già una query con questo nome verrà sostituita.</p>
            {dialogError && <p className="error" role="alert" data-testid="analysis-dialog-error">{dialogError}</p>}
            <div className="modal-actions">
              <button type="button" onClick={() => setSaveOpen(false)}>Annulla</button>
              <button type="submit" className="primary" data-testid="analysis-save-confirm">Salva</button>
            </div>
          </form>
        </div>
      )}

      {loadOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" data-testid="analysis-load-dialog">
            <h3>Carica query</h3>
            {saved.data && saved.data.length === 0 && <p className="muted" data-testid="analysis-load-empty">Nessuna query salvata.</p>}
            <ul className="saved-list">
              {(saved.data ?? []).map((q) => (
                <li key={q.id} data-testid={`analysis-saved-${q.id}`}>
                  <button className="saved-name" data-testid={`analysis-load-${q.id}`} onClick={() => { setSql(q.sql); setLoadedName(q.name); setLoadOpen(false); setResult(null); setError(null); setInfo(null); }}>
                    <b>{q.name}</b>
                    <small className="muted">{formatDate(q.updatedAt.slice(0, 10))} — {q.sql.replace(/\s+/g, ' ').slice(0, 80)}</small>
                  </button>
                  <button className="danger" title="Elimina" aria-label={`Elimina ${q.name}`} data-testid={`analysis-delete-${q.id}`} onClick={() => removeSaved(q)}>🗑</button>
                </li>
              ))}
            </ul>
            {dialogError && <p className="error" role="alert">{dialogError}</p>}
            <div className="modal-actions"><button onClick={() => setLoadOpen(false)} data-testid="analysis-load-close">Chiudi</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
