import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Versioni installate delle tecnologie mostrate in Impostazioni → Info (lette da node_modules al momento della compilazione).
const version = (name: string): string => {
  try { return JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')).version as string; } catch { return '—'; }
};
const APP_DEPS = { React: version('react'), TypeScript: version('typescript'), Vite: version('vite'), 'Chart.js': version('chart.js'), 'better-sqlite3': version('better-sqlite3') };

// Il renderer vive in src/renderer; il build finisce in dist/renderer,
// da cui Electron lo carica con percorsi relativi (base './').
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  define: { __APP_DEPS__: JSON.stringify(APP_DEPS) },
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // Librerie in file separati dal codice dell'app: nessun file supera i 500 kB (avviso di Vite),
        // e il codice dell'app resta piccolo. L'app si carica da disco: i file extra non costano rete.
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-chart', test: /node_modules[\\/](chart\.js|@kurkle[\\/]colors)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
});
