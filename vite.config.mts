import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Il renderer vive in src/renderer; il build finisce in dist/renderer,
// da cui Electron lo carica con percorsi relativi (base './').
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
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
