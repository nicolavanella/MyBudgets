import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');

describe('compilazione dell\'interfaccia (F30)', () => {
  it('nessun file supera i 500 kB (niente avviso di Vite) e React e Chart.js stanno in file separati', () => {
    const out = mkdtempSync(join(tmpdir(), 'mybudgets-build-'));
    const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
    const res = spawnSync(process.execPath, [vite, 'build', '--outDir', out, '--emptyOutDir'], { cwd: root, encoding: 'utf8' });
    const log = `${res.stdout}\n${res.stderr}`;
    expect(res.status, log).toBe(0);
    expect(log).not.toContain('(!)'); // l'avviso «Some chunks are larger than 500 kB»
    expect(log).not.toMatch(/larger than 500/i);

    const assets = readdirSync(join(out, 'assets')).filter((f) => f.endsWith('.js'));
    for (const f of assets) expect(statSync(join(out, 'assets', f)).size, f).toBeLessThan(500 * 1000);
    expect(assets.some((f) => f.startsWith('vendor-react'))).toBe(true);
    expect(assets.some((f) => f.startsWith('vendor-chart'))).toBe(true);

    // la pagina carica tutti i file con percorsi relativi (serve per aprirla da disco in Electron)
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).toMatch(/src="\.\/assets\/index-[^"]+\.js"/);
    expect(html).toMatch(/href="\.\/assets\/vendor-react-[^"]+\.js"/);
    expect(html).not.toMatch(/(src|href)="\/(?!\/)/); // nessun percorso assoluto dalla radice
  }, 60_000);
});
