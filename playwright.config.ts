import { defineConfig } from '@playwright/test';

// Test end-to-end dell'app Electron reale (richiede `npm run build`).
// Su Linux senza display: xvfb-run -a npm run test:e2e
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
});
