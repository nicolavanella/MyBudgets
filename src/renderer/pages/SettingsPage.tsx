import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import type {
  BackupSettings, CsvFile, DatabaseCsvInspection, DatabaseImportResult, MysqlConnectionConfig, MysqlImportResult,
} from '../../shared/types';
import { api, errorMessage, files } from '../lib/api';
import { formatDateTimeUtc, formatSize } from '../lib/format';
import { useAsync } from '../lib/useAsync';

type TabId = 'info' | 'backup' | 'csv' | 'mysql';

const TABS: { id: TabId; label: string; adminOnly: boolean; note?: string }[] = [
  { id: 'info', label: 'Info', adminOnly: false },
  { id: 'backup', label: 'Backup automatico', adminOnly: true, note: 'Il backup riguarda i dati di tutti gli utenti ed è riservato agli amministratori.' },
  { id: 'csv', label: 'Esporta/Importa database (CSV)', adminOnly: true, note: "L'esportazione e l'importazione del database riguardano i dati di tutti gli utenti e sono riservate agli amministratori." },
  { id: 'mysql', label: 'Database MySQL', adminOnly: true, note: "L'importazione da MySQL riguarda i dati di tutti gli utenti ed è riservata agli amministratori." },
];

/**
 * Impostazioni divise in schede: Info, Backup automatico, Esporta/Importa database (CSV), Database MySQL.
 * Le schede sul database sono riservate agli amministratori (agli altri mostrano una nota). I pannelli restano
 * montati e si nascondono soltanto: cambiando scheda non si perde ciò che si stava facendo (es. un'anteprima di importazione).
 */
export function SettingsPage({ onDataChanged, dataVersion, isAdmin }: { onDataChanged: () => void; dataVersion: number; isAdmin: boolean }) {
  const info = useAsync(() => api.appInfo(), [dataVersion]);
  const [tab, setTab] = useState<TabId>('info');

  // Frecce sinistra/destra spostano la selezione tra le schede (come da convenzione dei tab).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    setTab(next.id);
    document.getElementById(`settings-tab-${next.id}`)?.focus();
  };

  const panel = (id: TabId, children: ReactNode) => {
    const def = TABS.find((t) => t.id === id)!;
    return (
      <div role="tabpanel" aria-labelledby={`settings-tab-${id}`} hidden={tab !== id} data-testid={`settings-panel-${id}`}>
        {def.adminOnly && !isAdmin ? (
          <section className="card" data-testid="admin-only-note">
            <h3>{def.label}</h3>
            <p className="muted">{def.note}</p>
          </section>
        ) : children}
      </div>
    );
  };

  return (
    <div>
      <h2>Impostazioni</h2>
      <div className="tabs" role="tablist" aria-label="Sezioni delle impostazioni" onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`settings-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            className={tab === t.id ? 'tab active' : 'tab'}
            data-testid={`settings-tab-${t.id}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {panel('info', (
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
      ))}
      {panel('backup', <BackupCard dataVersion={dataVersion} />)}
      {panel('csv', (
        <>
          <DatabaseExport dataVersion={dataVersion} />
          <DatabaseImport onDataChanged={onDataChanged} />
        </>
      ))}
      {panel('mysql', <MysqlImport onDataChanged={onDataChanged} />)}
    </div>
  );
}

/** Backup automatico alla chiusura dell'app: cartella, attivazione, esecuzione manuale e stato (max 10 backup). */
function BackupCard({ dataVersion }: { dataVersion: number }) {
  const [version, setVersion] = useState(0);
  const settings = useAsync<BackupSettings>(() => api.getBackupSettings(), [dataVersion, version]);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const s = settings.data;
  const reload = () => setVersion((n) => n + 1);
  // La casella risponde subito al clic; se il salvataggio fallisce torna al valore reale.
  const [enabled, setEnabled] = useState(false);
  useEffect(() => { if (s) setEnabled(s.enabled); }, [s]);

  async function save(next: { folder: string | null; enabled: boolean }) {
    try {
      await api.saveBackupSettings(next);
      setMessage(null);
      reload();
    } catch (err) {
      setMessage({ text: errorMessage(err), error: true });
    }
  }

  async function chooseFolder() {
    try {
      const folder = await files.chooseFolder();
      if (folder) await save({ folder, enabled: s?.enabled ?? false });
    } catch (err) {
      setMessage({ text: errorMessage(err), error: true });
    }
  }

  async function runNow() {
    setBusy(true);
    try {
      const run = await api.runBackupNow();
      setMessage({ text: `Backup creato: ${run.message}` });
    } catch (err) {
      setMessage({ text: errorMessage(err), error: true });
    } finally {
      setBusy(false);
      reload();
    }
  }

  return (
    <section className="card" data-testid="backup-card">
      <h3>Backup automatico</h3>
      <p className="muted">
        Alla chiusura dell'app viene salvata una copia completa del database (tutti gli utenti) nella cartella scelta. Si conservano al massimo
        {' '}{s?.maxBackups ?? 10} backup: dall'undicesimo il più vecchio viene sostituito. Attenzione: i backup contengono tutti i dati e le password
        cifrate e non sono protetti da cifratura: conservali in un posto sicuro.
      </p>
      <div className="toolbar">
        <span data-testid="backup-folder">{s?.folder ? <code>{s.folder}</code> : <span className="muted">Nessuna cartella impostata</span>}</span>
        <button onClick={chooseFolder} data-testid="backup-choose">Scegli cartella…</button>
        <button disabled={!s?.folder} onClick={() => save({ folder: null, enabled: false })} data-testid="backup-clear">Rimuovi</button>
      </div>
      <label className="check" title={s?.folder ? undefined : 'Imposta prima la cartella di backup'}>
        <input
          type="checkbox"
          data-testid="backup-enabled"
          checked={enabled}
          disabled={!s?.folder}
          onChange={(e) => { setEnabled(e.target.checked); void save({ folder: s?.folder ?? null, enabled: e.target.checked }); }}
        />
        <span>Backup automatico alla chiusura dell'app</span>
      </label>
      <div className="toolbar">
        <button disabled={!s?.folder || busy} onClick={runNow} data-testid="backup-run">{busy ? 'Backup in corso…' : 'Esegui backup adesso'}</button>
      </div>
      {s?.last && (
        <p className={s.last.ok ? 'info' : 'error'} data-testid="backup-last">
          Ultimo backup ({s.last.trigger === 'quit' ? 'alla chiusura' : 'manuale'}), {formatDateTimeUtc(s.last.at)}: {s.last.ok ? `riuscito — ${s.last.message}` : `NON riuscito — ${s.last.message}`}
        </p>
      )}
      {message && <p className={message.error ? 'error' : 'info'} role={message.error ? 'alert' : undefined} data-testid="backup-message">{message.text}</p>}
      {settings.error && <p className="error">{settings.error}</p>}
      {s && s.backups.length > 0 && (
        <div className="table-scroll" data-testid="backup-list">
          <table>
            <thead><tr><th>File</th><th>Creato</th><th className="num">Dimensione</th></tr></thead>
            <tbody>
              {s.backups.map((b) => (
                <tr key={b.name}><td className="text" title={b.name}>{b.name}</td><td>{b.createdAt}</td><td className="num">{formatSize(b.size)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Esporta le tabelle scelte come file CSV (uno per tabella) in una cartella. */
function DatabaseExport({ dataVersion }: { dataVersion: number }) {
  const tables = useAsync(() => api.listDatabaseTables(), [dataVersion]);
  const [selected, setSelected] = useState<Set<string> | null>(null); // null = tutte (valore iniziale)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const all = tables.data?.map((t) => t.table) ?? [];
  const chosen = selected ?? new Set(all);

  const toggle = (table: string) => {
    const next = new Set(chosen);
    if (next.has(table)) next.delete(table);
    else next.add(table);
    setSelected(next);
  };

  async function exportTables() {
    try {
      const result = await api.exportDatabaseCsv([...chosen]);
      const saved = await files.saveFolder(result.files);
      setMessage(saved ? { text: `Esportate ${saved.count} tabelle in ${saved.dir}` } : null);
    } catch (err) {
      setMessage({ text: errorMessage(err), error: true });
    }
  }

  return (
    <section className="card" data-testid="db-export">
      <h3>Esporta database (CSV)</h3>
      <p className="muted">
        Crea un file CSV per ogni tabella scelta, con le colonne grezze (id compresi), nella cartella che indichi.
        Di default sono selezionate tutte le tabelle. Attenzione: la tabella <code>user</code> contiene le password cifrate.
      </p>
      <div className="toolbar">
        <button onClick={() => setSelected(new Set(all))}>Seleziona tutte</button>
        <button onClick={() => setSelected(new Set())}>Deseleziona tutte</button>
      </div>
      <div className="check-grid">
        {(tables.data ?? []).map((t) => (
          <label key={t.table} className="check">
            <input
              type="checkbox"
              data-testid={`export-table-${t.table}`}
              checked={chosen.has(t.table)}
              onChange={() => toggle(t.table)}
            />
            <span>{t.table} <span className="muted">({t.rows})</span></span>
          </label>
        ))}
      </div>
      <div className="toolbar">
        <button className="primary" disabled={chosen.size === 0} onClick={exportTables} data-testid="db-export-run">
          Esporta {chosen.size} {chosen.size === 1 ? 'tabella' : 'tabelle'}…
        </button>
      </div>
      {tables.error && <p className="error">{tables.error}</p>}
      {message && <p className={message.error ? 'error' : 'info'} data-testid="db-export-info">{message.text}</p>}
    </section>
  );
}

/** Importa i CSV di una cartella sostituendo il contenuto delle tabelle scelte. */
function DatabaseImport({ onDataChanged }: { onDataChanged: () => void }) {
  const [folder, setFolder] = useState<{ dir: string; files: CsvFile[] } | null>(null);
  const [inspection, setInspection] = useState<DatabaseCsvInspection | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<DatabaseImportResult | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function chooseFolder() {
    try {
      const picked = await files.openFolder();
      if (!picked) return;
      const found = await api.inspectDatabaseCsv(picked.files);
      setFolder(picked);
      setInspection(found);
      setSelected(new Set(found.tables.filter((t) => t.errors.length === 0).map((t) => t.table)));
      setResult(null);
      setMessage(found.tables.length === 0 ? { text: 'Nessun file CSV riconosciuto in questa cartella.', error: true } : null);
    } catch (err) {
      setMessage({ text: errorMessage(err), error: true });
    }
  }

  const toggle = (table: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(table)) next.delete(table);
      else next.add(table);
      return next;
    });

  async function runImport() {
    if (!folder || selected.size === 0) return;
    const names = [...selected].join(', ');
    if (!window.confirm(`Il contenuto di queste tabelle verrà SOSTITUITO con quello dei file CSV:\n\n${names}\n\nContinuare?`)) return;
    setBusy(true);
    try {
      const res = await api.importDatabaseCsv(folder.files, [...selected]);
      setResult(res);
      setMessage({ text: `Importazione completata: ${res.total} righe in ${Object.keys(res.tables).length} tabelle.` });
      onDataChanged();
    } catch (err) {
      setResult(null);
      setMessage({ text: errorMessage(err), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" data-testid="db-import">
      <h3>Importa database (CSV)</h3>
      <p className="muted">
        Scegli una cartella con i file CSV (<code>expense.csv</code>, <code>account.csv</code>…, come quelli dell'esportazione).
        Il contenuto delle tabelle selezionate viene sostituito, tutto o niente: in caso di errore non cambia nulla.
        I campi vuoti diventano «assenti» (NULL).
      </p>
      <div className="toolbar">
        <button onClick={chooseFolder} data-testid="db-import-choose">Scegli cartella…</button>
        {folder && <span className="muted">{folder.dir}</span>}
      </div>

      {inspection && inspection.tables.length > 0 && (
        <>
          <div className="table-scroll">
            <table>
              <thead><tr><th /><th>Tabella</th><th>File</th><th className="num">Righe</th><th>Controllo</th></tr></thead>
              <tbody>
                {inspection.tables.map((t) => (
                  <tr key={t.table}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Importa ${t.table}`}
                        data-testid={`import-table-${t.table}`}
                        checked={selected.has(t.table)}
                        disabled={t.errors.length > 0}
                        onChange={() => toggle(t.table)}
                      />
                    </td>
                    <td>{t.table}</td>
                    <td>{t.file}</td>
                    <td className="num">{t.rows}</td>
                    <td className={t.errors.length > 0 ? 'text error' : 'text positive'} title={t.errors.join('\n')}>
                      {t.errors.length > 0 ? t.errors[0] : 'OK'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {inspection.ignored.length > 0 && <p className="muted">File ignorati: {inspection.ignored.join(', ')}</p>}
          <div className="toolbar">
            <button className="primary" disabled={busy || selected.size === 0} onClick={runImport} data-testid="db-import-run">
              {busy ? 'Importazione…' : `Importa ${selected.size} ${selected.size === 1 ? 'tabella' : 'tabelle'}`}
            </button>
          </div>
        </>
      )}
      {message && <p className={message.error ? 'error import-message' : 'info'} data-testid="db-import-info">{message.text}</p>}
      {result && <ul className="plain">{Object.entries(result.tables).map(([t, n]) => <li key={t}>{t}: {n}</li>)}</ul>}
    </section>
  );
}

/** Copia tutti i dati dal vecchio database MySQL (sola lettura). */
function MysqlImport({ onDataChanged }: { onDataChanged: () => void }) {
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
  );
}
