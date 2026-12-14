import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Il renderer vive in src/renderer; il build finisce in dist/renderer,
// da cui Electron lo carica con percorsi relativi (base './').
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  build: { outDir: '../../dist/renderer', emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
