import { defineConfig } from '@playwright/test';

// Prova di fumo sull'app IMPACCHETTATA (non su `electron .`): `npm run pack` e poi
//   MYBUDGETS_PACKAGED=release/linux-unpacked/mybudgets xvfb-run -a npm run test:packaged
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'packaged.spec.ts',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
});
