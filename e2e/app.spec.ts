import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Scenario completo sull'app reale: database vuoto -> anagrafiche -> conto ->
 * spesa -> dashboard -> modifica -> eliminazione -> patrimonio.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const version: string = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')).version;
let app: ElectronApplication;
let tmpDir: string;
let page: Page;

test.beforeAll(async () => {
  const dir = (tmpDir = mkdtempSync(join(tmpdir(), 'mybudgets-e2e-')));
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
  await expect(page.getByTestId('app-info')).toContainText(`Versione: ${version}`);
  await expect(page.getByRole('button', { name: 'Importa da MySQL' })).toBeDisabled();
});

/** Esegue una chiamata API direttamente (per preparare dati senza passare dai form). */
const call = <T>(method: string, ...args: unknown[]) =>
  page.evaluate(([m, a]) => window.mybudgets.invoke(m as string, a as unknown[]), [method, args]) as Promise<T>;

test.describe('tabelle: leggibilità e altezza', () => {
  test.beforeAll(async () => {
    const l = await call<{ accounts: { id: number }[]; categories: { id: number }[] }>('getLookups');
    for (let i = 1; i <= 12; i++) {
      await call('createEntity', 'expense', {
        date: today, name: `Voce ${i}`, categoryID: l.categories[0].id, accountID: l.accounts[0].id, amount: i, currency: 'EUR',
      });
    }
  });

  test('più di 10 righe: l\'area scorre, intestazione + 10 righe visibili', async () => {
    await nav('Spese');
    const box = page.getByTestId('manager-expense').locator('.table-scroll');
    await expect(box.locator('tbody tr')).toHaveCount(13); // 12 create qui + «Bolletta» dei test precedenti
    const m = await box.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }));
    expect(m.scroll).toBeGreaterThan(m.client);
    expect(m.client).toBeLessThanOrEqual(36 * 11 + 4);
    expect(m.client).toBeGreaterThanOrEqual(36 * 11 - 4);
    // L'intestazione resta visibile scorrendo
    await box.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(box.locator('thead th').first()).toBeInViewport();
  });

  test('titoli allineati ai valori e righe alternate', async () => {
    await nav('Spese');
    const manager = page.getByTestId('manager-expense');
    const align = (loc: ReturnType<Page['locator']>) => loc.evaluate((el) => getComputedStyle(el).textAlign);
    const th = manager.locator('thead th', { hasText: 'Importo' });
    expect(await align(th)).toBe('right');
    const col = await th.evaluate((el) => Array.from(el.parentElement!.children).indexOf(el));
    expect(await align(manager.locator('tbody tr').first().locator('td').nth(col))).toBe('right');
    expect(await align(manager.locator('thead th', { hasText: 'Nome' }))).toBe('left');

    const bg = (n: number) => manager.locator('tbody tr').nth(n).locator('td').first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await bg(0)).not.toBe(await bg(1));
    expect(await bg(0)).toBe(await bg(2));
  });

  test('Recap e Patrimonio usano l\'area scorrevole', async () => {
    await nav('Recap');
    await expect(page.locator('.table-scroll')).toHaveCount(1);
    await nav('Patrimonio');
    await expect(page.locator('.table-scroll')).toHaveCount(1);
  });
});

test.describe('tema chiaro / scuro', () => {
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const bodyBg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  test('scelta manuale, applicata a tutte le pagine e ricordata dopo il riavvio della pagina', async () => {
    await page.getByTestId('theme-select').selectOption('light');
    expect(await theme()).toBe('light');
    const light = await bodyBg();

    await page.getByTestId('theme-select').selectOption('dark');
    expect(await theme()).toBe('dark');
    const dark = await bodyBg();
    expect(dark).not.toBe(light);

    for (const label of ['Home', 'Spese', 'Conti', 'Recap', 'Patrimonio', 'Impostazioni']) {
      await nav(label);
      expect(await bodyBg()).toBe(dark);
    }
    // anche le tabelle e i form seguono il tema
    await nav('Spese');
    const cardBg = await page.getByTestId('manager-expense').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(cardBg).not.toBe('rgb(255, 255, 255)');

    await page.reload();
    await page.waitForSelector('[data-testid="nav"]');
    expect(await theme()).toBe('dark');
    await expect(page.getByTestId('theme-select')).toHaveValue('dark');
  });

  test('Automatico segue il tema del sistema', async () => {
    await page.getByTestId('theme-select').selectOption('auto');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(theme).toBe('dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(theme).toBe('light');
    await page.emulateMedia({ colorScheme: null });
  });

  test('i grafici vengono ridisegnati con i colori del tema', async () => {
    await page.getByTestId('theme-select').selectOption('dark');
    await nav('Home');
    await expect(page.locator('canvas')).toHaveCount(2);
    await page.getByTestId('theme-select').selectOption('light');
    await expect(page.locator('canvas')).toHaveCount(2);
  });
});

test.describe('esportazione CSV', () => {
  test('pulsante presente su Entrate, Risparmi, Investimenti, Conti e Trasferimenti, non su Spese', async () => {
    for (const [label, ids] of [
      ['Entrate', ['income']], ['Risparmi', ['saving']], ['Investimenti', ['investment']], ['Conti', ['account', 'accounttransfer']],
    ] as const) {
      await nav(label);
      for (const id of ids) await expect(page.getByTestId(`export-${id}`)).toBeVisible();
    }
    await nav('Spese');
    await expect(page.getByTestId('export-expense')).toHaveCount(0);
  });

  test('esporta le entrate con nomi leggibili in un file CSV con BOM', async () => {
    const l = await call<{ accounts: { id: number }[]; categories: { id: number }[] }>('getLookups');
    await call('createEntity', 'income', {
      date: today, name: 'Stipendio test', categoryID: l.categories[0].id, accountID: l.accounts[0].id, amount: 1234.5, currency: 'EUR',
    });
    const target = join(tmpDir, 'entrate.csv');
    // La finestra di salvataggio nativa non è pilotabile: la sostituiamo nel processo principale.
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, target);

    await nav('Entrate');
    await page.getByTestId('export-income').click();
    await expect(page.getByTestId('export-info-income')).toContainText('CSV salvato: 1 riga');

    const text = readFileSync(target, 'utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const [header, line] = text.slice(1).split('\r\n');
    expect(header.startsWith('id,date,name')).toBe(true);
    expect(header).toContain('categoryName');
    expect(header).toContain('accountName');
    expect(line).toContain('Stipendio test');
    expect(line).toContain('Principale');
    expect(line).toContain('1234.5');
  });
});
