import { useState } from 'react';
import type { CsvImportResult, MysqlConnectionConfig, MysqlImportResult } from '../../shared/types';
import { api, errorMessage, files } from '../lib/api';
import { useAsync } from '../lib/useAsync';

export function SettingsPage({ onDataChanged }: { onDataChanged: () => void }) {
  const info = useAsync(() => api.appInfo(), []);
  const [csvMsg, setCsvMsg] = useState<string | null>(null);
  const [csvResult, setCsvResult] = useState<CsvImportResult | null>(null);

  async function exportCsv() {
    try {
      const res = await api.exportExpensesCsv();
      const saved = await files.save(res.suggestedName, res.csv);
      setCsvMsg(saved ? `Esportate ${res.count} spese.` : 'Esportazione annullata.');
    } catch (err) { setCsvMsg(errorMessage(err)); }
  }

  async function importCsv() {
    try {
      const text = await files.open();
      if (text === null) return;
      const res = await api.importExpensesCsv(text);
      setCsvResult(res);
      setCsvMsg(res.errors.length === 0 ? `Importate ${res.imported} spese.` : 'Nessuna spesa importata: correggi gli errori e riprova.');
      if (res.imported > 0) onDataChanged();
    } catch (err) { setCsvMsg(errorMessage(err)); setCsvResult(null); }
  }

  const [cfg, setCfg] = useState<MysqlConnectionConfig>({ host: 'localhost', port: 3306, user: '', password: '', database: 'mybudgets' });
  const [busy, setBusy] = useState(false);
  const [mysqlMsg, setMysqlMsg] = useState<string | null>(null);
  const [mysqlRes, setMysqlRes] = useState<MysqlImportResult | null>(null);

  async function importMysql() {
    if (!window.confirm('Tutti i dati attuali dell\'app verranno SOSTITUITI con quelli del database MySQL. Continuare?')) return;
    setBusy(true);
    setMysqlMsg(null);
    try {
      const res = await api.importFromMysql(cfg);
      setMysqlRes(res);
      setMysqlMsg(`Importazione completata: ${res.total} righe copiate.`);
      onDataChanged();
    } catch (err) { setMysqlMsg(errorMessage(err)); setMysqlRes(null); }
    finally { setBusy(false); }
  }

  const set = <K extends keyof MysqlConnectionConfig>(k: K, v: MysqlConnectionConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));

  return (
    <div>
      <h2>Impostazioni</h2>
      <section className="card" data-testid="app-info">
        <h3>Informazioni</h3>
        {info.data && (
          <ul className="plain">
            <li>Versione: {info.data.version}</li>
            <li>Utente: {info.data.username} (ID {info.data.userId})</li>
            <li>Database: <code>{info.data.dbPath}</code></li>
          </ul>
        )}
      </section>

      <section className="card">
        <h3>Spese in CSV</h3>
        <div className="toolbar">
          <button onClick={exportCsv}>Esporta spese…</button>
          <button onClick={importCsv}>Importa spese…</button>
        </div>
        <p className="muted">
          Colonne riconosciute per nome: categoryID, accountID, name, date (AAAA-MM-GG), amount, currency; facoltative: description, tags.
          Le colonne Id e userID vengono ignorate. L'importazione è «tutto o niente».
        </p>
        {csvMsg && <p>{csvMsg}</p>}
        {csvResult && csvResult.errors.length > 0 && (
          <ul className="error">{csvResult.errors.map((e) => <li key={e.line}>Riga {e.line}: {e.message}</li>)}</ul>
        )}
      </section>

      <section className="card">
        <h3>Importa dal database MySQL</h3>
        <p className="muted">Copia tutti i dati dal vecchio database MySQL (sola lettura) sostituendo quelli presenti nell'app.</p>
        <div className="form-grid">
          <label><span>Host</span><input aria-label="Host" value={cfg.host} onChange={(e) => set('host', e.target.value)} /></label>
          <label><span>Porta</span><input aria-label="Porta" type="number" value={cfg.port} onChange={(e) => set('port', Number(e.target.value))} /></label>
          <label><span>Utente</span><input aria-label="Utente MySQL" value={cfg.user} onChange={(e) => set('user', e.target.value)} /></label>
          <label><span>Password</span><input aria-label="Password MySQL" type="password" value={cfg.password} onChange={(e) => set('password', e.target.value)} /></label>
          <label><span>Database</span><input aria-label="Database" value={cfg.database} onChange={(e) => set('database', e.target.value)} /></label>
        </div>
        <div className="toolbar"><button className="primary" disabled={busy || !cfg.user} onClick={importMysql}>{busy ? 'Importazione…' : 'Importa da MySQL'}</button></div>
        {mysqlMsg && <p>{mysqlMsg}</p>}
        {mysqlRes && (
          <ul className="plain">{Object.entries(mysqlRes.tables).map(([t, n]) => <li key={t}>{t}: {n}</li>)}</ul>
        )}
      </section>
    </div>
  );
}
