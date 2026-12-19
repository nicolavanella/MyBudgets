import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const build = pkg.build;
const targets = (platform: string): string[] => build[platform].target.map((t: { target: string }) => t.target);

describe('configurazione degli installer (F22)', () => {
  it('Windows: installer NSIS guidato, per utente, con scelta cartella e senza cancellare i dati alla disinstallazione', () => {
    expect(targets('win')).toEqual(['nsis']);
    expect(build.nsis).toMatchObject({
      oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true, createStartMenuShortcut: true, deleteAppDataOnUninstall: false, language: '1040',
    });
  });

  it('macOS: dmg per x64 e arm64; Linux: AppImage e deb', () => {
    expect(targets('mac')).toEqual(['dmg']);
    expect(build.mac.target[0].arch).toEqual(['x64', 'arm64']);
    expect(targets('linux').sort()).toEqual(['AppImage', 'deb']);
    expect(build.linux.maintainer).toMatch(/<.+@.+>/); // richiesto dal .deb
  });

  it('i file di default viaggiano nelle risorse e ci sono tutti', () => {
    expect(build.extraResources).toEqual([{ from: 'resources/defaults', to: 'defaults' }]);
    for (const f of ['currency', 'categorygroup', 'category']) expect(existsSync(join(root, 'resources', 'defaults', `${f}.csv`)), f).toBe(true);
  });

  it('il pacchetto contiene solo l\'app compilata e usa i binari SQLite precompilati (nessuna ricompilazione)', () => {
    expect(build.files).toEqual(['dist/**/*', 'package.json']);
    expect(build.npmRebuild).toBe(false);
    expect(pkg.main).toBe('dist/main/main/main.js');
    expect(existsSync(join(root, 'node_modules', 'better-sqlite3', 'prebuilds', 'win32-x64.node'))).toBe(true);
    expect(existsSync(join(root, 'node_modules', 'better-sqlite3', 'prebuilds', 'darwin-arm64.node'))).toBe(true);
    expect(existsSync(join(root, 'node_modules', 'better-sqlite3', 'prebuilds', 'linux-x64.node'))).toBe(true);
  });

  it('a runtime serve solo better-sqlite3; il resto è dipendenza di sviluppo', () => {
    expect(Object.keys(pkg.dependencies)).toEqual(['better-sqlite3']);
    expect(pkg.optionalDependencies).toBeUndefined(); // nessuna dipendenza opzionale (MySQL è stato rimosso)
    expect(JSON.stringify(pkg)).not.toMatch(/mysql/i);
    for (const d of ['electron', 'electron-builder', 'react', 'react-dom', 'chart.js', 'vite']) expect(pkg.devDependencies[d], d).toBeDefined();
  });

  it('ogni piattaforma esclude i binari SQLite delle altre', () => {
    expect(build.win.files.join(' ')).toMatch(/darwin,linux,linuxmusl/);
    expect(build.mac.files.join(' ')).toMatch(/linux,linuxmusl,win32/);
    expect(build.linux.files.join(' ')).toMatch(/darwin,win32/);
  });

  it('icona, script e flusso CI presenti', () => {
    expect(existsSync(join(root, 'build', 'icon.png'))).toBe(true);
    expect(existsSync(join(root, 'scripts', 'dist.cjs'))).toBe(true);
    for (const s of ['pack', 'dist', 'dist:win', 'dist:mac', 'dist:linux', 'test:packaged']) expect(pkg.scripts[s], s).toBeDefined();
    const workflow = readFileSync(join(root, '.github', 'workflows', 'build.yml'), 'utf8');
    for (const os of ['windows-latest', 'macos-latest', 'ubuntu-latest']) expect(workflow).toContain(os);
    expect(workflow).toContain('dist:win');
    expect(workflow).toContain('dist:mac');
    expect(workflow).toContain('dist:linux');
  });

  it('lo script di build rifiuta il pacchetto Mac fuori da macOS e le piattaforme sconosciute', async () => {
    const { spawnSync } = await import('node:child_process');
    const run = (arg: string) => spawnSync(process.execPath, [join(root, 'scripts', 'dist.cjs'), arg], { encoding: 'utf8' });
    const unknown = run('amiga');
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toMatch(/Piattaforma sconosciuta/);
    if (process.platform !== 'darwin') {
      const mac = run('mac');
      expect(mac.status).toBe(1);
      expect(mac.stderr).toMatch(/solo su un Mac/);
    }
  });
});
