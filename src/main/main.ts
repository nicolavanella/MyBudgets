import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createApi, createAuthApi } from './api';
import { AuthService } from './auth/authService';
import { assertAdmin } from './auth/permissions';
import { readAutologinUserId } from './config';
import { SqliteDatabase } from './db/sqliteDatabase';
import { runMigrations } from './db/migrate';
import { SQLITE_MIGRATIONS } from './db/schema';
import { DomainError } from './errors';
import { ElectronSecretStore } from './electronSecretStore';
import { BackupService } from './services/backup';
import { applyDefaultData } from './services/defaultData';
import { ensureUserExists, SessionUserContext } from './userContext';

/** Avvio: apre il DB, applica le migrazioni, registra l'API e crea la finestra. */
async function bootstrap(): Promise<void> {
  const userDataDir = app.getPath('userData');
  const dbPath = process.env.MYBUDGETS_DB ?? join(userDataDir, 'mybudgets.sqlite');
  mkdirSync(dirname(dbPath), { recursive: true });

  const db = SqliteDatabase.open(dbPath);
  await runMigrations(db, SQLITE_MIGRATIONS);

  // Dati di default (valute, gruppi e categorie): solo al primo avvio e solo se le tabelle sono vuote.
  const defaultsDir = app.isPackaged
    ? join(process.resourcesPath, 'defaults')
    : join(app.getAppPath(), 'resources', 'defaults');
  await applyDefaultData(db, defaultsDir);

  // Sessione: nessun utente finché non si fa login (o non si ripristina «Resta connesso»).
  const session = new SessionUserContext();
  const auth = new AuthService({ db, session, secrets: new ElectronSecretStore(userDataDir) });
  await auth.restoreSession();

  // Accesso automatico: SOLO sviluppo/test (variabile d'ambiente MYBUDGETS_USER_ID).
  const autologin = readAutologinUserId();
  if (autologin !== null) {
    await ensureUserExists(db, autologin);
    await auth.loginAs(autologin);
  }

  const backup = new BackupService(db);
  const requireAdmin = () => assertAdmin(db, session.getCurrentUserId());

  const api = {
    ...createApi({ db, userContext: session, appVersion: app.getVersion(), dbPath, backup, defaultsDir, afterImport: () => auth.revalidateSession() }),
    ...createAuthApi(auth),
  };
  const methods = api as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;

  // Unico canale IPC per l'API: accetta solo i metodi dichiarati nel contratto.
  ipcMain.handle('api', async (_event, method: string, args: unknown[]) => {
    if (!Object.prototype.hasOwnProperty.call(methods, method)) {
      return { ok: false, error: { code: 'INTERNAL', message: `Metodo sconosciuto: ${method}` } };
    }
    try {
      return { ok: true, data: await methods[method](...(Array.isArray(args) ? args : [])) };
    } catch (err) {
      if (err instanceof DomainError) return { ok: false, error: { code: err.code, message: err.message } };
      console.error(`Errore in ${method}:`, err);
      return { ok: false, error: { code: 'INTERNAL', message: 'Errore interno dell\'applicazione' } };
    }
  });

  // Finestre di dialogo per file (CSV): restano nel main perché l'UI non accede al file system.
  ipcMain.handle('dialog:saveText', async (_e, suggestedName: string, content: string) => {
    session.getCurrentUserId(); // richiede un utente connesso
    const res = await dialog.showSaveDialog({
      defaultPath: suggestedName,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (res.canceled || !res.filePath) return false;
    // BOM UTF-8 iniziale: Excel riconosce così correttamente accenti e simboli.
    writeFileSync(res.filePath, '\uFEFF' + content, 'utf8');
    return true;
  });
  ipcMain.handle('dialog:openText', async () => {
    session.getCurrentUserId();
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return readFileSync(res.filePaths[0], 'utf8');
  });

  // Esportazione database: scrive un file CSV per tabella nella cartella scelta dall'utente.
  ipcMain.handle('dialog:saveFiles', async (_e, list: { name: string; content: string }[]) => {
    await requireAdmin();
    const res = await dialog.showOpenDialog({
      title: 'Scegli la cartella in cui salvare i file CSV',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const dir = res.filePaths[0];
    for (const file of list) {
      // Difesa: il nome deve essere un semplice «tabella.csv», mai un percorso.
      if (basename(file.name) !== file.name || !/^[A-Za-z0-9_]+\.csv$/.test(file.name)) {
        throw new Error(`Nome file non valido: ${file.name}`);
      }
      writeFileSync(join(dir, file.name), '\uFEFF' + file.content, 'utf8');
    }
    return { dir, count: list.length };
  });

  // Cartella dei backup automatici (solo amministratori).
  ipcMain.handle('dialog:chooseFolder', async () => {
    await requireAdmin();
    const res = await dialog.showOpenDialog({
      title: 'Scegli la cartella dei backup',
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  // Importazione database: legge tutti i file .csv della cartella scelta (max 50 MB ciascuno).
  ipcMain.handle('dialog:openFolder', async () => {
    await requireAdmin();
    const res = await dialog.showOpenDialog({
      title: 'Scegli la cartella con i file CSV da importare',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const dir = res.filePaths[0];
    const files = readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith('.csv'))
      .filter((name) => statSync(join(dir, name)).size <= 50 * 1024 * 1024)
      .map((name) => ({ name, content: readFileSync(join(dir, name), 'utf8') }));
    return { dir, files };
  });

  // Chiusura: chiusa l'ultima finestra si esce; prima dell'uscita, se attivo, si esegue il backup
  // (al massimo 30 secondi, un errore non blocca la chiusura) e poi si chiude il database.
  let closing = false;
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (closing) return;
    closing = true;
    event.preventDefault();
    void (async () => {
      try {
        await Promise.race([backup.runIfEnabled(), new Promise((resolve) => setTimeout(resolve, 30_000))]);
      } catch (err) {
        console.error('Backup alla chiusura non riuscito:', err);
      } finally {
        await db.close().catch(() => undefined);
        app.exit(0);
      }
    })();
  });

  createWindow();
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    title: 'MyBudgets',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // L'app è una sola pagina locale: nessuna nuova finestra e nessuna navigazione fuori da essa (anche se un
  // contenuto inatteso provasse ad aprire un link), e nessun permesso del browser (fotocamera, posizione…).
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const appUrl = win.webContents.getURL.bind(win.webContents);
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== appUrl()) event.preventDefault();
  });
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, '..', '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  if (!process.env.VITE_DEV_SERVER_URL) Menu.setApplicationMenu(null);
  return bootstrap();
}).catch((err) => {
  console.error('Avvio fallito:', err);
  dialog.showErrorBox('MyBudgets', `Impossibile avviare l'applicazione:\n${(err as Error).message}`);
  app.quit();
});
