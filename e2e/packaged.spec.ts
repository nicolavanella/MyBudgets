import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Prova di fumo sull'eseguibile impacchettato: parte, trova i file di default
 * inclusi nelle risorse, mostra la registrazione al primo avvio e permette di entrare.
 */
const executable = process.env.MYBUDGETS_PACKAGED;

test.skip(!executable, 'Imposta MYBUDGETS_PACKAGED con il percorso dell\'eseguibile (vedi playwright.packaged.config.ts)');

test('app impacchettata: primo avvio, default presenti, registrazione e accesso', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mybudgets-packaged-'));
  const args = [`--user-data-dir=${dir}`];
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  const app = await electron.launch({ executablePath: resolve(executable!), args, env: { ...process.env, MYBUDGETS_USER_ID: '' } });
  const page = await app.firstWindow();
  await expect(page.getByTestId('auth-page')).toBeVisible();
  await expect(page.getByTestId('register-form')).toBeVisible(); // database vuoto: parte dalla registrazione

  await page.getByTestId('register-username').fill('prova');
  await page.getByTestId('register-fullname').fill('Utente Prova');
  await page.getByTestId('register-email').fill('prova@esempio.it');
  await page.getByTestId('register-password').fill('Segreta123');
  await page.getByTestId('register-confirm').fill('Segreta123');
  await page.getByTestId('register-submit').click();
  await expect(page.getByTestId('current-user')).toContainText('prova');

  const lookups = await page.evaluate(() => window.mybudgets.invoke('getLookups', [])) as {
    categoryGroups: unknown[]; categories: unknown[]; currencies: { code: string }[];
  };
  expect(lookups.categoryGroups).toHaveLength(4);
  expect(lookups.categories).toHaveLength(29);
  expect(lookups.currencies.map((c) => c.code).sort()).toEqual(['CHF', 'EUR', 'GBP', 'USD']);
  await app.close();
});
