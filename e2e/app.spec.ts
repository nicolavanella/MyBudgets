import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Scenario completo sull'app reale: database vuoto -> anagrafiche -> conto ->
 * spesa -> dashboard -> modifica -> eliminazione -> patrimonio.
 */
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mybudgets-e2e-'));
  const args = ['.']; // package.json -> main: dist/main/main/main.js
  // Come root (container/CI) Chromium richiede --no-sandbox.
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  app = await electron.launch({
    args,
    env: { ...process.env, MYBUDGETS_DB: join(dir, 'e2e.sqlite'), MYBUDGETS_USER_ID: '3' },
  });
  page = await app.firstWindow();
  page.on('dialog', (d) => void d.accept()); // conferme di eliminazione
  await page.waitForSelector('[data-testid="nav"]');
});

test.afterAll(async () => {
  await app.close();
});

const nav = (label: string) => page.getByTestId('nav').getByRole('button', { name: label, exact: true }).click();
const today = new Date().toISOString().slice(0, 10);

test('avvio: utente corrente 3 e database vuoto', async () => {
  await expect(page.getByText('Utente: utente3 (ID 3)')).toBeVisible();
  await expect(page.getByTestId('total-Uscite')).toContainText('0,00');
});

test('creazione di gruppo, categoria e conto', async () => {
  await nav('Anagrafiche');
  await page.getByTestId('new-categorygroup').click();
  await page.getByLabel('Nome').fill('Casa');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByTestId('manager-categorygroup').getByText('Casa')).toBeVisible();

  await page.getByTestId('new-category').click();
  await page.getByLabel('Gruppo').selectOption({ index: 1 });
  await page.getByLabel('Nome').fill('Affitto');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByTestId('manager-category').getByText('Affitto')).toBeVisible();

  await nav('Conti');
  await page.getByTestId('new-account').click();
  await page.getByLabel('Nome').fill('Principale');
  await page.getByLabel('Saldo iniziale', { exact: true }).fill('1000');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByTestId('manager-account').getByText('Principale')).toBeVisible();
  await expect(page.locator('[data-testid^="balance-"]').first()).toContainText('1.000,00');
});

test('la validazione mostra l\'errore e non salva', async () => {
  await nav('Spese');
  await page.getByTestId('new-expense').click();
  await page.getByLabel('Categoria').selectOption({ index: 1 });
  await page.getByLabel('Conto').selectOption({ index: 1 });
  await page.getByLabel('Importo').fill('12');
  await page.getByLabel('Nome').fill('');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByRole('alert')).toContainText('Nome è obbligatorio');
  await page.getByRole('button', { name: 'Annulla' }).click();
});

test('spesa: crea, vede nella dashboard e nel saldo, modifica, elimina', async () => {
  await nav('Spese');
  await page.getByTestId('new-expense').click();
  await page.getByLabel('Nome').fill('Affitto mese');
  await page.getByLabel('Categoria').selectOption({ index: 1 });
  await page.getByLabel('Conto').selectOption({ index: 1 });
  await page.getByLabel('Importo').fill('500');
  await page.getByLabel('Data').fill(today);
  await page.getByRole('button', { name: 'Salva' }).click();
  const row = page.getByTestId('manager-expense').getByRole('row', { name: /Affitto mese/ });
  await expect(row).toContainText('500,00');

  await nav('Home');
  await expect(page.getByTestId('total-Uscite')).toContainText('500,00');

  await nav('Conti');
  await expect(page.locator('[data-testid^="balance-"]').first()).toContainText('500,00');
  await page.getByTestId('manager-account').getByText('Principale').click();
  await expect(page.getByTestId('movements')).toContainText('Affitto mese');

  await nav('Spese');
  await page.getByTestId('manager-expense').getByRole('button', { name: 'Modifica' }).click();
  await page.getByLabel('Importo').fill('450');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByTestId('manager-expense')).toContainText('450,00');
  await nav('Home');
  await expect(page.getByTestId('total-Uscite')).toContainText('450,00');

  await nav('Spese');
  await page.getByTestId('manager-expense').getByRole('button', { name: 'Elimina' }).click();
  await expect(page.getByTestId('manager-expense')).toContainText('Nessun elemento');
});

test('un conto usato non si elimina: messaggio chiaro', async () => {
  await nav('Spese');
  await page.getByTestId('new-expense').click();
  await page.getByLabel('Nome').fill('Bolletta');
  await page.getByLabel('Categoria').selectOption({ index: 1 });
  await page.getByLabel('Conto').selectOption({ index: 1 });
  await page.getByLabel('Importo').fill('30');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByTestId('manager-expense')).toContainText('Bolletta');

  await nav('Conti');
  await page.getByTestId('manager-account').getByRole('button', { name: 'Elimina' }).click();
  await expect(page.getByRole('alert')).toContainText('in uso');
});

test('patrimonio: salva e aggiorna min/max', async () => {
  await nav('Patrimonio');
  await page.getByLabel('Cash').fill('1000');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.locator('tbody tr').first()).toContainText('1.000,00');
  await page.getByLabel('Cash').fill('1500');
  await page.getByRole('button', { name: 'Salva' }).click();
  await page.getByLabel('Cash').fill('1200');
  await page.getByRole('button', { name: 'Salva' }).click();
  const cells = page.locator('tbody tr').first().locator('td');
  await expect(cells.nth(2)).toContainText('1.200,00'); // importo
  await expect(cells.nth(3)).toContainText('1.000,00'); // min
  await expect(cells.nth(4)).toContainText('1.500,00'); // max
});

test('impostazioni: informazioni e sezione MySQL', async () => {
  await nav('Impostazioni');
  await expect(page.getByTestId('app-info')).toContainText('Versione: 0.1.0');
  await expect(page.getByRole('button', { name: 'Importa da MySQL' })).toBeDisabled();
});
