import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import BetterSqlite3 from 'better-sqlite3';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { priorityColor, typeColors } from '../src/renderer/lib/colors';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';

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

/** Esegue una chiamata API direttamente (per preparare dati senza passare dai form). */
const call = <T>(method: string, ...args: unknown[]) =>
  page.evaluate(([m, a]) => window.mybudgets.invoke(m as string, a as unknown[]), [method, args]) as Promise<T>;


test('avvio: utente 3 (accesso automatico) e dati di default presenti', async () => {
  await expect(page.getByTestId('current-user')).toHaveText('Utente: utente3 (ID 3)');
  await expect(page.getByTestId('total-Uscite')).toContainText('0,00');
  // al primo avvio ci sono già valute, 4 gruppi e 29 categorie (file in resources/defaults)
  const l = await call<{ categoryGroups: { name: string; type: string }[]; categories: unknown[]; currencies: { code: string }[] }>('getLookups');
  expect(l.categoryGroups.map((g) => [g.name, g.type])).toEqual(
    expect.arrayContaining([['Income', 'INCOME'], ['Expense', 'EXPENSE'], ['Saving', 'SAVING'], ['Investment', 'INVESTMENT']]),
  );
  expect(l.categoryGroups).toHaveLength(4);
  expect(l.categories).toHaveLength(29);
  expect(l.currencies.map((c) => c.code).sort()).toEqual(['CHF', 'EUR', 'GBP', 'USD']);
});

test('creazione di gruppo, categoria e conto', async () => {
  await nav('Anagrafiche');
  await page.getByTestId('new-categorygroup').click();
  await page.getByLabel('Nome').fill('Casa');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByTestId('manager-categorygroup').getByText('Casa')).toBeVisible();

  await page.getByTestId('new-category').click();
  await page.getByLabel('Gruppo').selectOption({ label: 'Casa (Generico)' });
  await page.getByLabel('Nome').fill('Affitto');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByTestId('manager-category').getByRole('cell', { name: 'Affitto', exact: true })).toBeVisible();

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


test.describe('tabelle: leggibilità e altezza', () => {
  test.beforeAll(async () => {
    const l = await call<{ accounts: { id: number }[]; categories: { id: number; groupName: string }[] }>('getLookups');
    const expenseCategory = l.categories.find((c) => c.groupName === 'Expense')!; // le categorie sono in ordine di id: la prima è un'entrata
    for (let i = 1; i <= 12; i++) {
      await call('createEntity', 'expense', {
        date: today, name: `Voce ${i}`, categoryID: expenseCategory.id, accountID: l.accounts[0].id, amount: i, currency: 'EUR',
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
  test('pulsante presente su Spese, Entrate, Risparmi, Investimenti, Conti e Trasferimenti', async () => {
    for (const [label, ids] of [
      ['Spese', ['expense']], ['Entrate', ['income']], ['Risparmi', ['saving']], ['Investimenti', ['investment']], ['Conti', ['account', 'accounttransfer']],
    ] as const) {
      await nav(label);
      for (const id of ids) await expect(page.getByTestId(`export-${id}`)).toBeVisible();
    }
    // «Importa CSV» esiste solo per le spese
    await nav('Spese');
    await expect(page.getByTestId('import-expense')).toBeVisible();
    await nav('Entrate');
    await expect(page.getByTestId('import-income')).toHaveCount(0);
  });

  test('esporta le entrate con nomi leggibili in un file CSV con BOM', async () => {
    const l = await call<{ accounts: { id: number }[]; categories: { id: number; groupName: string }[] }>('getLookups');
    const incomeCategory = l.categories.find((c) => c.groupName === 'Income')!;
    await call('createEntity', 'income', {
      date: today, name: 'Stipendio test', categoryID: incomeCategory.id, accountID: l.accounts[0].id, amount: 1234.5, currency: 'EUR',
    });
    const target = join(tmpDir, 'entrate.csv');
    // La finestra di salvataggio nativa non è pilotabile: la sostituiamo nel processo principale.
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, target);

    await nav('Entrate');
    await page.getByTestId('export-income').click();
    await expect(page.getByTestId('csv-info-income')).toContainText('CSV salvato: 1 riga');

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

/** Sostituisce la finestra nativa «apri file/cartella» nel processo principale (non è pilotabile da Playwright). */
const stubOpenDialog = (target: ElectronApplication, paths: string[]) =>
  target.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: p })) as typeof dialog.showOpenDialog;
  }, paths);

test.describe('categorie adatte al form (F17)', () => {
  test.beforeAll(async () => {
    await call('createEntity', 'categorygroup', { name: 'Entrate-e2e', type: 'INCOME' });
    await call('createEntity', 'categorygroup', { name: 'Spese-e2e', type: 'EXPENSE' });
    const lookups = await call<{ categoryGroups: { id: number; name: string }[] }>('getLookups');
    const id = (n: string) => lookups.categoryGroups.find((g) => g.name === n)!.id;
    await call('createEntity', 'category', { groupID: id('Entrate-e2e'), name: 'Cat-entrata', priority: 0 });
    await call('createEntity', 'category', { groupID: id('Spese-e2e'), name: 'Cat-spesa', priority: 0 });
  });

  const options = async (page_: Page) => page_.getByLabel('Categoria').locator('option').allTextContents();

  test('Spese: solo categorie di tipo Spesa (e Generiche); Entrate: solo Entrata (e Generiche)', async () => {
    await nav('Spese');
    await page.getByTestId('new-expense').click();
    const spese = await options(page);
    expect(spese.some((o) => o.includes('Cat-spesa'))).toBe(true);
    expect(spese.some((o) => o.includes('Affitto'))).toBe(true); // gruppo «Casa» = Generico
    expect(spese.some((o) => o.includes('Cat-entrata'))).toBe(false);
    await page.getByRole('button', { name: 'Annulla' }).click();

    await nav('Entrate');
    await page.getByTestId('new-income').click();
    const entrate = await options(page);
    expect(entrate.some((o) => o.includes('Cat-entrata'))).toBe(true);
    expect(entrate.some((o) => o.includes('Affitto'))).toBe(true);
    expect(entrate.some((o) => o.includes('Cat-spesa'))).toBe(false);
    await page.getByRole('button', { name: 'Annulla' }).click();
  });

  test('la categoria già assegnata resta selezionabile in modifica anche se di altro tipo', async () => {
    const l = await call<{ accounts: { id: number }[]; categories: { id: number; name: string }[] }>('getLookups');
    const wrong = l.categories.find((c) => c.name === 'Cat-entrata')!;
    // dato "storico": creato dall'API ammesso solo con categoria valida, quindi lo si crea valido e si cambia il tipo del gruppo
    const g = await call<{ id: number }>('createEntity', 'categorygroup', { name: 'Storico-e2e', type: 'EXPENSE' });
    const c = await call<{ id: number }>('createEntity', 'category', { groupID: g.id, name: 'Cat-storica', priority: 0 });
    await call('createEntity', 'expense', { date: today, name: 'Legata', categoryID: c.id, accountID: l.accounts[0].id, amount: 3, currency: 'EUR' });
    await call('updateEntity', 'categorygroup', g.id, { type: 'INCOME' });
    expect(wrong).toBeDefined();

    await nav('Spese');
    await page.getByTestId('manager-expense').getByRole('row', { name: /Legata/ }).getByRole('button', { name: 'Modifica' }).click();
    const opts = await options(page);
    expect(opts.some((o) => o.includes('Cat-storica (altro tipo)'))).toBe(true);
    await page.getByLabel('Importo').fill('4');
    await page.getByRole('button', { name: 'Salva' }).click(); // salva senza cambiare categoria: ammesso
    await expect(page.getByTestId('manager-expense').getByRole('row', { name: /Legata/ })).toContainText('4,00');
  });

  test('Anagrafiche: il tipo del gruppo si sceglie e si vede nell\'elenco', async () => {
    await nav('Anagrafiche');
    await page.getByTestId('new-categorygroup').click();
    await page.getByLabel('Nome').fill('Gruppo risparmi');
    await page.getByLabel('Tipo').selectOption('SAVING');
    await page.getByRole('button', { name: 'Salva' }).click();
    await expect(page.getByTestId('manager-categorygroup').getByRole('row', { name: /Gruppo risparmi/ })).toContainText('Risparmio');
    await expect(page.getByTestId('manager-categorygroup').getByRole('row', { name: /Entrate-e2e/ })).toContainText('Entrata');
  });
});

test.describe('campo Detraibile', () => {
  test('è allineato a sinistra con gli altri campi e centrato sulla riga', async () => {
    await nav('Spese');
    await page.getByTestId('new-expense').click();
    const box = (label: string) => page.getByLabel(label, { exact: true }).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, centerY: r.top + r.height / 2 };
    });
    const check = await box('Detraibile');
    const valuta = await box('Valuta'); // stessa colonna del campo Detraibile
    const tag = await box('Tag'); // stessa riga
    expect(Math.abs(check.left - valuta.left)).toBeLessThan(2);
    expect(Math.abs(check.centerY - tag.centerY)).toBeLessThan(5);
    await page.getByRole('button', { name: 'Annulla' }).click();
  });

  test('presente e allineato anche nelle Entrate', async () => {
    await nav('Entrate');
    await page.getByTestId('new-income').click();
    const left = (label: string) => page.getByLabel(label, { exact: true }).evaluate((el) => el.getBoundingClientRect().left);
    const check = await left('Detraibile');
    expect([await left('Valuta'), await left('Fonte'), await left('Tag')].some((l) => Math.abs(l - check) < 2)).toBe(true);
    await page.getByRole('button', { name: 'Annulla' }).click();
  });
});

test.describe('ordinamento per colonna (F16)', () => {
  const firstAmount = () =>
    page.getByTestId('manager-expense').locator('tbody tr').first().locator('td.num').first().innerText();
  const names = () => page.getByTestId('manager-expense').locator('tbody tr td:nth-child(2)').allInnerTexts();

  test('clic sul titolo: crescente, decrescente, poi ordine originale', async () => {
    await nav('Spese');
    // Si attende che la tabella sia caricata (una riga nota) prima di leggere l'ordine di partenza.
    await expect(page.getByTestId('manager-expense').getByText('Voce 12', { exact: true })).toBeVisible();
    const initial = await names();
    const th = page.getByTestId('manager-expense').getByTestId('sort-amount');
    await expect(th).toHaveAttribute('aria-sort', 'none');

    await th.click();
    await expect(th).toHaveAttribute('aria-sort', 'ascending');
    expect(await firstAmount()).toContain('1,00');
    await expect(th).toContainText('▲');

    await th.click();
    await expect(th).toHaveAttribute('aria-sort', 'descending');
    expect(await firstAmount()).toContain('30,00');
    await expect(th).toContainText('▼');

    await th.click();
    await expect(th).toHaveAttribute('aria-sort', 'none');
    expect(await names()).toEqual(initial);
  });

  test('ordina anche per testo (da tastiera) e passando da una colonna all\'altra', async () => {
    await nav('Spese');
    const manager = page.getByTestId('manager-expense');
    await expect(manager.getByText('Voce 12', { exact: true })).toBeVisible(); // dati caricati
    const nameTh = manager.getByTestId('sort-name');
    await nameTh.focus();
    await page.keyboard.press('Enter');
    const asc = await names();
    expect(asc).toEqual([...asc].sort((a, b) => a.localeCompare(b, 'it', { numeric: true, sensitivity: 'base' })));
    // cliccando un'altra colonna la prima torna neutra
    await manager.getByTestId('sort-amount').click();
    await expect(nameTh).toHaveAttribute('aria-sort', 'none');
    await expect(manager.getByTestId('sort-amount')).toHaveAttribute('aria-sort', 'ascending');
  });

  test('presente su Recap, Patrimonio, Conti e Trasferimenti', async () => {
    await nav('Recap');
    await page.getByTestId('sort-totalExpense').click();
    await expect(page.getByTestId('sort-totalExpense')).toHaveAttribute('aria-sort', 'ascending');
    await nav('Patrimonio');
    await page.getByTestId('sort-amount').click();
    await expect(page.getByTestId('sort-amount')).toHaveAttribute('aria-sort', 'ascending');
    await nav('Conti');
    await page.getByTestId('manager-account').getByTestId('sort-currentAmount').click();
    await expect(page.getByTestId('manager-account').getByTestId('sort-currentAmount')).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.getByTestId('manager-accounttransfer').getByTestId('sort-amount')).toBeVisible();
  });
});

test.describe('CSV delle spese nella pagina Spese', () => {
  test('esporta e importa dalla pagina Spese; in Impostazioni non c\'è più', async () => {
    const l = await call<{ accounts: { id: number }[]; categories: { id: number; name: string }[] }>('getLookups');
    const cat = l.categories.find((c) => c.name === 'Cat-spesa')!;
    const csvPath = join(tmpDir, 'import-spese.csv');
    writeFileSync(csvPath,
      'name,amount,date,currency,categoryID,accountID,isTaxDeductible\n' +
      `Importata A,10.5,${today},EUR,${cat.id},${l.accounts[0].id},1\n` +
      `Importata B,20,${today},EUR,${cat.id},${l.accounts[0].id},0\n`);
    await stubOpenDialog(app, [csvPath]);

    await nav('Spese');
    await page.getByTestId('import-expense').click();
    await expect(page.getByTestId('csv-info-expense')).toContainText('Importate 2 spese');
    await expect(page.getByTestId('manager-expense')).toContainText('Importata A');

    // file con una riga errata: non importa nulla e mostra gli errori
    writeFileSync(csvPath, `name,amount,date,currency,categoryID,accountID\nBuona,1,${today},EUR,${cat.id},${l.accounts[0].id}\nErrata,1,31/12/2026,EUR,${cat.id},${l.accounts[0].id}`);
    await page.getByTestId('import-expense').click();
    await expect(page.getByTestId('csv-info-expense')).toContainText('Nessuna spesa importata');
    await expect(page.getByTestId('import-errors-expense')).toContainText('Riga 3');
    await expect(page.getByTestId('manager-expense')).not.toContainText('Buona');

    // esportazione
    const out = join(tmpDir, 'spese.csv');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, out);
    await page.getByTestId('export-expense').click();
    await expect(page.getByTestId('csv-info-expense')).toContainText('CSV salvato');
    const text = readFileSync(out, 'utf8');
    expect(text).toContain('Importata A');
    expect(text.split('\r\n')[0]).toContain('categoryName');

    await nav('Impostazioni');
    await expect(page.getByText('Esporta spese…')).toHaveCount(0);
    await expect(page.getByText('Importa spese…')).toHaveCount(0);
  });
});

test.describe('database in CSV (F18)', () => {
  test('esportazione: di default tutte le tabelle; si può scegliere un sottoinsieme', async () => {
    await nav('Impostazioni');
    const boxes = page.locator('[data-testid^="export-table-"]');
    await expect(boxes).toHaveCount(17);
    await expect(page.locator('[data-testid^="export-table-"]:checked')).toHaveCount(17);

    const dirAll = join(tmpDir, 'export-all');
    mkdirSync(dirAll);
    await stubOpenDialog(app, [dirAll]);
    await page.getByTestId('db-export-run').click();
    await expect(page.getByTestId('db-export-info')).toContainText('Esportate 17 tabelle');
    expect(readdirSync(dirAll)).toHaveLength(17);

    await page.getByRole('button', { name: 'Deseleziona tutte' }).click();
    await expect(page.getByTestId('db-export-run')).toBeDisabled();
    await page.getByTestId('export-table-expense').check();
    await page.getByTestId('export-table-account').check();
    const dirSome = join(tmpDir, 'export-some');
    mkdirSync(dirSome);
    await stubOpenDialog(app, [dirSome]);
    await page.getByTestId('db-export-run').click();
    await expect(page.getByTestId('db-export-info')).toContainText('Esportate 2 tabelle');
    expect(readdirSync(dirSome).sort()).toEqual(['account.csv', 'expense.csv']);
    const expenseCsv = readFileSync(join(dirSome, 'expense.csv'), 'utf8');
    expect(expenseCsv.charCodeAt(0)).toBe(0xfeff);
    expect(expenseCsv).toContain('Importata A');
  });

  test('importazione: controllo dei file e rifiuto se una tabella è ancora in uso (nulla cambia)', async () => {
    const dir = join(tmpDir, 'import-in-uso');
    mkdirSync(dir);
    copyFileSync(join(__dirname, '..', 'tests', 'fixtures', 'categorygroup.csv'), join(dir, 'categorygroup.csv'));
    copyFileSync(join(__dirname, '..', 'tests', 'fixtures', 'category.csv'), join(dir, 'category.csv'));
    writeFileSync(join(dir, 'appunti.csv'), 'a,b');
    await stubOpenDialog(app, [dir]);

    await nav('Impostazioni');
    await page.getByTestId('db-import-choose').click();
    await expect(page.getByTestId('db-import')).toContainText('File ignorati: appunti.csv');
    await expect(page.getByTestId('import-table-categorygroup')).toBeChecked();
    await expect(page.getByTestId('import-table-category')).toBeChecked();
    await expect(page.getByTestId('db-import')).toContainText('29');

    await page.getByTestId('db-import-run').click(); // la conferma viene accettata dal gestore dei dialog
    await expect(page.getByTestId('db-import-info')).toContainText('Impossibile sostituire «category»');
    // i dati non sono cambiati
    const l = await call<{ categoryGroups: { name: string }[] }>('getLookups');
    expect(l.categoryGroups.some((g) => g.name === 'Spese-e2e')).toBe(true);
  });
});

type Lk = {
  accounts: { id: number; name: string }[];
  categories: { id: number; name: string; groupName: string; groupType: string; groupColor: string | null; priority: number }[];
  categoryGroups: { id: number; name: string; type: string; color: string | null }[];
};
const lookups = () => call<Lk>('getLookups');
/** Riapre una pagina passando dalla Home: i dati creati via API mentre si è già sulla pagina non la ricaricano da soli. */
const reopen = async (label: string) => {
  await nav('Home');
  await nav(label);
};
const inType = (l: Lk, type: string) => l.categories.filter((c) => c.groupType === type);
const num = (text: string) => Number(text.replace(/[^\d,-]/g, '').replace(',', '.'));

test.describe('filtro anni, ricerca e riepiloghi (F26)', () => {
  test('il filtro Anno parte da 10 anni fa', async () => {
    await reopen('Spese');
    const years = page.getByTestId('period-filter').getByLabel('Anno').locator('option');
    await expect(years).toHaveCount(12);
    await expect(years.first()).toHaveText(String(new Date().getFullYear() - 10));
    await expect(years.last()).toHaveText(String(new Date().getFullYear() + 1));
  });

  test('Spese: la ricerca (anche senza accenti) restringe tabella, riepiloghi e grafico, e si svuota', async () => {
    const l = await lookups();
    const cat = inType(l, 'EXPENSE')[0];
    await call('createEntity', 'expense', {
      date: today, name: 'Caffè zzricerca', description: 'zzcolazione veloce', tags: 'zzbar', categoryID: cat.id,
      accountID: l.accounts[0].id, amount: 5.5, currency: 'EUR',
    });
    await reopen('Spese');
    const manager = page.getByTestId('manager-expense');
    const search = page.getByTestId('search-input');
    await expect(search).toHaveAttribute('placeholder', /tag/);
    await expect(manager.locator('tbody tr').first()).toBeVisible();
    const before = await manager.locator('tbody tr').count();
    expect(before).toBeGreaterThan(5);

    await search.fill('caffe zzricerca'); // senza accento e con più parole
    await expect(manager.locator('tbody tr')).toHaveCount(1);
    await expect(manager).toContainText('Caffè zzricerca');
    await expect(page.getByTestId('search-count')).toHaveText('1 risultato per «caffe zzricerca»');
    // tabelle accessorie e grafico seguono la ricerca
    await expect(page.getByTestId('summary-category').locator('tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('summary-category').locator('tfoot')).toContainText('5,50');
    await expect(page.getByTestId('summary-priority').locator('tfoot')).toContainText('5,50');
    await expect(page.getByTestId('chart-expense')).toHaveAttribute('data-colors', /^\["#[0-9a-f]{6}"\]$/i);

    // campi: descrizione, tag, categoria, data
    for (const [text, rows] of [['zzcolazione', 1], ['zzbar', 1], ['ZZBAR', 1]] as const) {
      await search.fill(text);
      await expect(manager.locator('tbody tr'), text).toHaveCount(rows);
    }
    await search.fill(`${cat.name} zzricerca`);
    await expect(manager.locator('tbody tr')).toHaveCount(1);
    const [y, m, d] = today.split('-');
    await search.fill(`${d}/${m}/${y} zzricerca`);
    await expect(manager.locator('tbody tr')).toHaveCount(1);
    await search.fill(`${m}/${y} zzricerca`);
    await expect(manager.locator('tbody tr')).toHaveCount(1);
    await search.fill('01/01/1999');
    await expect(page.getByTestId('search-count')).toContainText('Nessun risultato');
    await expect(manager.getByText('Nessun elemento')).toBeVisible();

    // la ricerca si svuota con ✕ e con Esc e ripristina l'elenco
    await search.fill('zzricerca');
    await expect(manager.locator('tbody tr')).toHaveCount(1);
    await page.getByTestId('search-clear').click();
    await expect(search).toHaveValue('');
    await expect(manager.locator('tbody tr')).toHaveCount(before);
    await expect(page.getByTestId('search-count')).toHaveCount(0);
    await search.fill('zzricerca');
    await search.press('Escape');
    await expect(search).toHaveValue('');
  });

  test('la ricerca resta attiva cambiando il periodo e l\'esportazione contiene solo le righe trovate', async () => {
    await reopen('Spese');
    const manager = page.getByTestId('manager-expense');
    await page.getByTestId('search-input').fill('zzricerca');
    await expect(manager.locator('tbody tr')).toHaveCount(1);
    await page.getByTestId('period-filter').getByLabel('Filtro').selectOption('year');
    await expect(manager.locator('tbody tr')).toHaveCount(1); // stessa ricerca, periodo più ampio
    await page.getByTestId('period-filter').getByLabel('Filtro').selectOption('all');
    await expect(manager.locator('tbody tr')).toHaveCount(1);

    const out = join(tmpDir, 'spese-trovate.csv');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, out);
    await page.getByTestId('export-expense').click();
    await expect(page.getByTestId('csv-info-expense')).toContainText('CSV salvato: 1 riga');
    const text = readFileSync(out, 'utf8');
    expect(text).toContain('Caffè zzricerca');
    expect(text).not.toContain('Voce 1');
    await page.getByTestId('search-input').fill('');
    await page.getByTestId('period-filter').getByLabel('Filtro').selectOption('month');
  });

  test('Entrate: la ricerca aggiorna anche il grafico per anno e categoria', async () => {
    const l = await lookups();
    const [c1, c2] = inType(l, 'INCOME');
    for (const [cat, name, amount] of [[c1, 'Busta zzpaga', 1000], [c2, 'Premio zzbonus', 300]] as const) {
      await call('createEntity', 'income', { date: today, name, categoryID: cat.id, accountID: l.accounts[0].id, amount, currency: 'EUR' });
    }
    await reopen('Entrate');
    const chart = page.getByTestId('chart-income');
    await expect(chart).toBeVisible();
    const colorsAll = JSON.parse((await chart.getAttribute('data-colors')) as string) as string[];
    expect(colorsAll.length).toBeGreaterThanOrEqual(2);

    await page.getByTestId('search-input').fill('zzbonus');
    await expect(page.getByTestId('manager-income').locator('tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('summary-priority').locator('tfoot')).toContainText('300,00');
    await expect.poll(async () => JSON.parse((await chart.getAttribute('data-colors')) as string).length).toBe(1);
    await page.getByTestId('search-input').fill('');
  });

  test('Risparmi e Investimenti: ricerca su nome e totale che segue le righe trovate (senza tag)', async () => {
    const l = await lookups();
    await call('createEntity', 'saving', { date: today, name: 'Fondo zzvacanza', categoryID: inType(l, 'SAVING')[0].id, accountID: l.accounts[0].id, currentAmount: 250, currency: 'EUR' });
    await call('createEntity', 'investment', { startDate: today, name: 'ETF zzmondo', categoryID: inType(l, 'INVESTMENT')[0].id, accountID: l.accounts[0].id, investedAmount: 1000, currentValue: 1100, currency: 'EUR' });

    await reopen('Risparmi');
    await expect(page.getByTestId('search-input')).not.toHaveAttribute('placeholder', /tag/);
    await page.getByTestId('search-input').fill('zzvacanza');
    await expect(page.getByTestId('manager-saving').locator('tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('manager-saving').locator('.table-total')).toHaveText('Totale: 250,00');

    await reopen('Investimenti');
    await page.getByTestId('search-input').fill('zzmondo');
    await expect(page.getByTestId('manager-investment').locator('tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('manager-investment').locator('.table-total')).toHaveText('Totale: 1.000,00');
    await page.getByTestId('search-input').fill('inesistente zzmondo');
    await expect(page.getByTestId('manager-investment').getByText('Nessun elemento')).toBeVisible();
  });

  test('«Per categoria» e «Per priorità» mostrano il numero di mesi della media', async () => {
    await reopen('Spese');
    await expect(page.getByTestId('months-category')).toHaveText('1 mese'); // filtro Mese
    await expect(page.getByTestId('months-priority')).toHaveText('1 mese');
    await page.getByTestId('period-filter').getByLabel('Filtro').selectOption('year');
    const expected = new Date().getMonth() + 1; // anno corrente: mesi trascorsi
    await expect(page.getByTestId('months-category')).toHaveText(expected === 1 ? '1 mese' : `${expected} mesi`);
    await page.getByTestId('period-filter').getByLabel('Anno').selectOption(String(new Date().getFullYear() - 1));
    await expect(page.getByTestId('months-category')).toHaveText('12 mesi'); // anno passato
    await page.getByTestId('period-filter').getByLabel('Filtro').selectOption('month');
    await page.getByTestId('period-filter').getByLabel('Anno').selectOption(String(new Date().getFullYear()));
  });

  test('con una ricerca la media usa comunque i mesi del periodo', async () => {
    await reopen('Spese');
    await page.getByTestId('period-filter').getByLabel('Filtro').selectOption('year');
    const months = new Date().getMonth() + 1;
    await page.getByTestId('search-input').fill('zzricerca');
    await expect(page.getByTestId('months-category')).toHaveText(months === 1 ? '1 mese' : `${months} mesi`);
    await expect(page.getByTestId('summary-category').locator('tbody tr').first()).toContainText(`${(5.5 / months).toFixed(2).replace('.', ',')}`);
    await page.getByTestId('search-input').fill('');
    await page.getByTestId('period-filter').getByLabel('Filtro').selectOption('month');
  });
});

test.describe('ordine per id (F26)', () => {
  test('«Per categoria» segue l\'ordine della tabella category, non l\'importo', async () => {
    const l = await lookups();
    const expense = inType(l, 'EXPENSE').filter((c) => c.groupName === 'Expense');
    const first = expense[0];
    const last = expense[expense.length - 1];
    // la PRIMA categoria (id minore) con un importo piccolo, l'ULTIMA con uno enorme: per importo l'ordine sarebbe inverso
    await call('createEntity', 'expense', { date: today, name: 'Piccola zzid', categoryID: first.id, accountID: l.accounts[0].id, amount: 1, currency: 'EUR' });
    await call('createEntity', 'expense', { date: today, name: 'Enorme zzid', categoryID: last.id, accountID: l.accounts[0].id, amount: 99999, currency: 'EUR' });
    await reopen('Spese');
    const names = await page.getByTestId('summary-category').locator('tbody tr td:first-child').allInnerTexts();
    const idOf = new Map(l.categories.map((c) => [c.name, c.id]));
    expect(names.length).toBeGreaterThanOrEqual(2);
    expect(names).toContain(first.name);
    expect(names).toContain(last.name);
    const ids = names.map((n) => idOf.get(n)!);
    expect(ids).toEqual([...ids].sort((a, b) => a - b)); // già in ordine di id
    expect(names.indexOf(first.name)).toBeLessThan(names.indexOf(last.name));
  });

  test('Anagrafiche e menu delle categorie nei form sono in ordine di id', async () => {
    const l = await lookups();
    await reopen('Anagrafiche');
    const rowNames = await page.getByTestId('manager-category').locator('tbody tr td:nth-child(2)').allInnerTexts();
    expect(rowNames).toEqual(l.categories.map((c) => c.name));
    const groupNames = await page.getByTestId('manager-categorygroup').locator('tbody tr td:first-child').allInnerTexts();
    expect(groupNames).toEqual(l.categoryGroups.map((g) => g.name));

    await reopen('Spese');
    await page.getByTestId('new-expense').click();
    const options = (await page.getByLabel('Categoria').locator('option').allTextContents()).filter((o) => o.includes('›'));
    const expected = l.categories.filter((c) => c.groupType === 'EXPENSE' || c.groupType === 'ANY').map((c) => `${c.groupName} › ${c.name}`);
    expect(options).toEqual(expected);
    await page.getByRole('button', { name: 'Annulla' }).click();
  });
});

test.describe('colori dei grafici dai gruppi (F27)', () => {
  const colorsOf = async (testId: string) => JSON.parse((await page.getByTestId(testId).getAttribute('data-colors')) as string) as string[];

  test('Home e Recap: le serie usano i colori dei gruppi (e li seguono se cambiano)', async () => {
    const l = await lookups();
    const expected = typeColors(l.categoryGroups);
    const order = [expected.INCOME, expected.EXPENSE, expected.SAVING, expected.INVESTMENT];
    expect(new Set(order).size).toBe(4); // i colori dei gruppi di default sono quattro e distinti
    await nav('Home');
    await expect.poll(() => colorsOf('chart-home-totals')).toEqual(order);
    await expect.poll(() => colorsOf('chart-home-monthly')).toEqual(order);
    await reopen('Recap');
    await expect.poll(() => colorsOf('chart-recap')).toEqual(order);

    // cambiando il colore del gruppo Entrata i grafici lo seguono
    const income = l.categoryGroups.find((g) => g.type === 'INCOME' && g.color)!;
    await call('updateEntity', 'categorygroup', income.id, { color: '#112233' });
    await nav('Home');
    await expect.poll(() => colorsOf('chart-home-totals')).toEqual(['#112233', ...order.slice(1)]);
    await reopen('Recap');
    await expect.poll(() => colorsOf('chart-recap')).toEqual(['#112233', ...order.slice(1)]);
    await call('updateEntity', 'categorygroup', income.id, { color: income.color });
  });

  test('Spese: due rossi, uno per le categorie principali (priorità 0) e uno per le extra', async () => {
    const l = await lookups();
    const expense = inType(l, 'EXPENSE').filter((c) => c.groupName === 'Expense');
    const principal = expense.find((c) => c.priority === 0)!;
    const extra = expense.find((c) => c.priority === 1)!;
    expect(principal && extra).toBeTruthy();
    for (const cat of [principal, extra]) {
      await call('createEntity', 'expense', { date: today, name: cat === principal ? 'Colore zzcolmain' : 'Colore zzcolextra', categoryID: cat.id, accountID: l.accounts[0].id, amount: 10, currency: 'EUR' });
    }
    await reopen('Spese');
    const base = principal.groupColor ?? typeColors(l.categoryGroups).EXPENSE;
    // nel grafico ci sono i due rossi (principali / extra); altri gruppi dei dati di prova possono aggiungere i propri colori
    await expect.poll(() => colorsOf('chart-expense')).toEqual(expect.arrayContaining([base, priorityColor(base, 1)]));
    expect(base).not.toBe(priorityColor(base, 1));
    await expect(page.getByTestId('expense-legend')).toContainText('Principali');
    await expect(page.getByTestId('expense-legend')).toContainText('Extra');
    // la ricerca che trova solo una categoria extra lascia un solo colore: la sfumatura più scura
    await page.getByTestId('search-input').fill('zzcolextra');
    await expect.poll(() => colorsOf('chart-expense')).toEqual([priorityColor(base, 1)]);
    await expect(page.getByTestId('expense-legend')).not.toContainText('Principali');
    await page.getByTestId('search-input').fill('');
  });

  test('Entrate: le categorie dello stesso gruppo hanno sfumature diverse del colore del gruppo', async () => {
    await reopen('Entrate');
    const api = await call<{ categories: { id: number }[] }>('getIncomeByYearCategory');
    expect(api.categories.length).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => (await colorsOf('chart-income')).length).toBe(api.categories.length);
    const colors = await colorsOf('chart-income');
    expect(new Set(colors).size).toBe(colors.length); // tutte distinte
  });
});

test.describe('Recap: Investimenti e Profitti (F28)', () => {
  test('Investimenti = importo investito, Profitti = valore attuale - investito, Patrimonio = Risparmi + Investimenti + Profitti', async () => {
    const l = await lookups();
    const mk = (name: string, invested: number, current: number | null) =>
      call('createEntity', 'investment', {
        startDate: today, name, categoryID: inType(l, 'INVESTMENT')[0].id, accountID: l.accounts[0].id,
        investedAmount: invested, currentValue: current, currency: 'EUR',
      });
    await mk('Guadagno zzrecap', 2000, 2300); // +300
    await mk('Perdita zzrecap', 500, 450); // -50
    await mk('Senza valore zzrecap', 100, null); // profitto 0

    const recap = await call<{ year: number; totalInvestment: number; totalProfit: number; totalSaving: number; totalWealth: number }[]>('getRecap');
    const row = recap.find((r) => r.year === new Date().getFullYear())!;

    await reopen('Recap');
    const headers = await page.locator('thead th').allInnerTexts();
    const clean = headers.map((h) => h.replace(/[▲▼]/g, '').trim());
    expect(clean).toEqual(expect.arrayContaining(['Investimenti', 'Profitti', 'Patrimonio']));
    expect(clean.indexOf('Profitti')).toBe(clean.indexOf('Investimenti') + 1); // la colonna è subito dopo
    const cells = await page.locator('tbody tr', { hasText: String(new Date().getFullYear()) }).first().locator('td').allInnerTexts();
    const at = (label: string) => num(cells[clean.indexOf(label)]);
    expect(at('Investimenti')).toBeCloseTo(row.totalInvestment, 2);
    expect(at('Profitti')).toBeCloseTo(row.totalProfit, 2);
    expect(row.totalInvestment).toBeGreaterThanOrEqual(2600); // 2000 + 500 + 100 (non il valore attuale)
    expect(row.totalProfit).toBeGreaterThanOrEqual(250); // +300 - 50 + 0
    expect(at('Patrimonio')).toBeCloseTo(at('Risparmi') + at('Investimenti') + at('Profitti'), 2);

    // la colonna si ordina come le altre
    await page.getByTestId('sort-totalProfit').click();
    await expect(page.getByTestId('sort-totalProfit')).toHaveAttribute('aria-sort', 'ascending');
  });
});

test.describe('importazione dei CSV di gruppi e categorie (stessi dati dei default)', () => {
  let app2: ElectronApplication;
  let page2: Page;

  test.beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mybudgets-e2e2-'));
    const args = ['.'];
    if (process.platform === 'linux') args.unshift('--no-sandbox');
    app2 = await electron.launch({ args, env: { ...process.env, MYBUDGETS_DB: join(dir, 'e2e2.sqlite'), MYBUDGETS_USER_ID: '3' } });
    page2 = await app2.firstWindow();
    page2.on('dialog', (d) => void d.accept());
    await page2.waitForSelector('[data-testid="nav"]');
  });
  test.afterAll(async () => {
    await app2.close();
  });

  const nav2 = (label: string) => page2.getByTestId('nav').getByRole('button', { name: label, exact: true }).click();

  test('importo i CSV di gruppi e categorie: i gruppi sono classificati e i form mostrano le categorie giuste', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mybudgets-csv-'));
    copyFileSync(join(__dirname, '..', 'tests', 'fixtures', 'categorygroup.csv'), join(dir, 'categorygroup.csv'));
    copyFileSync(join(__dirname, '..', 'tests', 'fixtures', 'category.csv'), join(dir, 'category.csv'));
    await stubOpenDialog(app2, [dir]);

    await nav2('Impostazioni');
    await page2.getByTestId('db-import-choose').click();
    await page2.getByTestId('db-import-run').click();
    await expect(page2.getByTestId('db-import-info')).toContainText('Importazione completata: 33 righe in 2 tabelle');

    await nav2('Anagrafiche');
    const groups = page2.getByTestId('manager-categorygroup');
    await expect(groups.getByRole('row', { name: /Income/ })).toContainText('Entrata');
    await expect(groups.getByRole('row', { name: /Expense/ })).toContainText('Spesa');
    await expect(groups.getByRole('row', { name: /Saving/ })).toContainText('Risparmio');
    await expect(groups.getByRole('row', { name: /Investment/ })).toContainText('Investimento');

    const countOptions = async (testId: string) => {
      await nav2(testId === 'new-expense' ? 'Spese' : testId === 'new-income' ? 'Entrate' : testId === 'new-saving' ? 'Risparmi' : 'Investimenti');
      await page2.getByTestId(testId).click();
      const opts = await page2.getByLabel('Categoria').locator('option').allTextContents();
      await page2.getByRole('button', { name: 'Annulla' }).click();
      return opts.filter((o) => o.includes('›'));
    };
    const spese = await countOptions('new-expense');
    expect(spese).toHaveLength(18);
    expect(spese.every((o) => o.startsWith('Expense ›'))).toBe(true);
    expect(await countOptions('new-income')).toHaveLength(4);
    expect(await countOptions('new-saving')).toHaveLength(3);
    expect(await countOptions('new-investment')).toHaveLength(4);
  });
});


// ───────────────────────── Accesso e registrazione (F20) ─────────────────────────

/** Avvia una nuova istanza dell'app con cartelle dati proprie; senza `autologin` si passa dalla pagina di accesso. */
async function launchApp(dir: string, opts: { autologin?: boolean; dbFile?: string } = {}) {
  const args = ['.', `--user-data-dir=${join(dir, 'userdata')}`];
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  const instance = await electron.launch({
    args,
    env: { ...process.env, MYBUDGETS_DB: opts.dbFile ?? join(dir, 'app.sqlite'), MYBUDGETS_USER_ID: opts.autologin ? '3' : '' },
  });
  const win = await instance.firstWindow();
  win.on('dialog', (d) => void d.accept());
  await win.waitForSelector('[data-testid="auth-page"], [data-testid="nav"]');
  return { instance, win };
}

const callOn = <T>(win: Page, method: string, ...args: unknown[]) =>
  win.evaluate(([m, a]) => window.mybudgets.invoke(m as string, a as unknown[]), [method, args]) as Promise<T>;

async function register(win: Page, u: { username: string; fullname: string; email: string; password: string; confirm?: string }) {
  await win.getByTestId('register-username').fill(u.username);
  await win.getByTestId('register-fullname').fill(u.fullname);
  await win.getByTestId('register-email').fill(u.email);
  await win.getByTestId('register-password').fill(u.password);
  await win.getByTestId('register-confirm').fill(u.confirm ?? u.password);
  await win.getByTestId('register-submit').click();
}

test.describe('accesso, registrazione e separazione dei dati', () => {
  test.describe.configure({ mode: 'serial' });
  let dir: string;
  let inst: ElectronApplication;
  let win: Page;

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'mybudgets-auth-'));
    ({ instance: inst, win } = await launchApp(dir));
  });
  test.afterAll(async () => {
    await inst.close();
  });

  test('primo avvio senza utenti: si parte dalla registrazione del primo account', async () => {
    await expect(win.getByTestId('auth-page')).toBeVisible();
    await expect(win.getByTestId('nav')).toHaveCount(0); // l'app non è accessibile
    await expect(win.getByTestId('register-form')).toBeVisible();
    await expect(win.getByTestId('register-form')).toContainText('diventerà l\'amministratore');
  });

  test('senza accesso le chiamate ai dati vengono rifiutate dal processo principale', async () => {
    for (const [method, args] of [['listEntities', ['account']], ['getLookups', []], ['listDatabaseTables', []], ['exportDatabaseCsv', [['user']]]] as const) {
      const message = await win.evaluate(
        async ([m, a]) => window.mybudgets.invoke(m as string, a as unknown[]).then(() => 'ACCETTATA', (e: Error) => e.message),
        [method, args],
      );
      expect(message, method).toBe('Accesso richiesto');
    }
  });

  test('registrazione: errori di validazione mostrati sotto ai campi, nessun account creato', async () => {
    await register(win, { username: 'ab', fullname: '', email: 'non-una-email', password: 'corta', confirm: 'altra' });
    const form = win.getByTestId('register-form');
    await expect(form).toContainText('Il nome utente deve avere da 3 a 50 caratteri');
    await expect(form).toContainText('Inserisci il nome completo');
    await expect(form).toContainText('Email non valida');
    await expect(form).toContainText('almeno 8 caratteri');
    await expect(win.getByTestId('nav')).toHaveCount(0);

    await win.getByTestId('register-username').fill('mario');
    await win.getByTestId('register-fullname').fill('Mario Rossi');
    await win.getByTestId('register-email').fill('mario@esempio.it');
    await win.getByTestId('register-password').fill('Segreta123');
    await win.getByTestId('register-confirm').fill('Diversa123');
    await win.getByTestId('register-submit').click();
    await expect(form).toContainText('Le due password non coincidono');
  });

  test('registrazione valida: si entra, i default ci sono e l\'account è amministratore', async () => {
    await win.getByTestId('register-confirm').fill('Segreta123');
    await win.getByTestId('register-submit').click();
    await expect(win.getByTestId('current-user')).toContainText('mario');
    await win.getByTestId('nav').getByRole('button', { name: 'Anagrafiche', exact: true }).click();
    await expect(win.getByTestId('manager-categorygroup')).toContainText('Income');
    await expect(win.getByTestId('manager-categorygroup')).toContainText('Investimento');
    const state = await callOn<{ user: { role: string } }>(win, 'getAuthState');
    expect(state.user.role).toBe('admin');
  });

  test('crea dati di Mario, poi esce', async () => {
    const acc = await callOn<{ id: number }>(win, 'createEntity', 'account', { name: 'Conto di Mario', currency: 'EUR', start_amount: 100 });
    const l = await callOn<{ categories: { id: number; groupName: string }[] }>(win, 'getLookups');
    const cat = l.categories.find((c) => c.groupName === 'Expense')!;
    await callOn(win, 'createEntity', 'expense', { date: today, name: 'Spesa di Mario', categoryID: cat.id, accountID: acc.id, amount: 12, currency: 'EUR' });
    await win.getByTestId('logout-button').click();
    await expect(win.getByTestId('auth-page')).toBeVisible();
    await expect(win.getByTestId('nav')).toHaveCount(0);
    // dopo il logout l'API è di nuovo chiusa
    const msg = await win.evaluate(() => window.mybudgets.invoke('listEntities', ['expense']).then(() => 'ACCETTATA', (e: Error) => e.message));
    expect(msg).toBe('Accesso richiesto');
  });

  test('accesso: password errata → errore generico; poi con email e password giusta si rivedono i dati', async () => {
    await expect(win.getByTestId('login-form')).toBeVisible(); // ora che esistono utenti si parte dall'accesso
    await win.getByTestId('login-identifier').fill('mario');
    await win.getByTestId('login-password').fill('Sbagliata1');
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('auth-error')).toHaveText('Nome utente o password non corretti');
    await win.getByTestId('login-identifier').fill('nessuno');
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('auth-error')).toHaveText('Nome utente o password non corretti'); // stesso messaggio

    await win.getByTestId('login-identifier').fill('MARIO@esempio.it');
    await win.getByTestId('login-password').fill('Segreta123');
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('current-user')).toContainText('mario');
    await win.getByTestId('nav').getByRole('button', { name: 'Spese', exact: true }).click();
    await expect(win.getByTestId('manager-expense')).toContainText('Spesa di Mario');
  });

  test('un secondo utente non vede i dati del primo e non può registrare lo stesso nome', async () => {
    await win.getByTestId('logout-button').click();
    await win.getByTestId('auth-tab-register').click();
    await register(win, { username: 'MARIO', fullname: 'Altro Mario', email: 'altro@esempio.it', password: 'Segreta123' });
    await expect(win.getByTestId('register-form')).toContainText('Nome utente già in uso');
    await win.getByTestId('register-username').fill('luigi');
    await win.getByTestId('register-submit').click();
    await expect(win.getByTestId('current-user')).toContainText('luigi');
    expect((await callOn<{ user: { role: string } }>(win, 'getAuthState')).user.role).toBe('user');

    for (const label of ['Spese', 'Conti']) {
      await win.getByTestId('nav').getByRole('button', { name: label, exact: true }).click();
      await expect(win.getByTestId(label === 'Spese' ? 'manager-expense' : 'manager-account')).not.toContainText('di Mario');
      await expect(win.getByTestId(label === 'Spese' ? 'manager-expense' : 'manager-account')).toContainText('Nessun elemento');
    }
    // le categorie, invece, sono comuni a tutti
    expect((await callOn<{ categories: unknown[] }>(win, 'getLookups')).categories).toHaveLength(29);
    await win.getByTestId('logout-button').click();
  });

  test('«Resta connesso»: se il sistema lo permette, al riavvio si rientra senza password', async () => {
    const remember = win.getByTestId('login-remember');
    if (await remember.isDisabled()) {
      // Es. Linux senza portachiavi: la funzione è disattivata e lo dice
      await expect(win.getByTestId('login-form')).toContainText('non disponibile');
      return;
    }
    await win.getByTestId('login-identifier').fill('mario');
    await win.getByTestId('login-password').fill('Segreta123');
    await remember.check();
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('current-user')).toContainText('mario');

    await inst.close();
    ({ instance: inst, win } = await launchApp(dir)); // stesse cartelle dati: «riavvio»
    await expect(win.getByTestId('current-user')).toContainText('mario');
    await win.getByTestId('logout-button').click();
    await inst.close();
    ({ instance: inst, win } = await launchApp(dir));
    await expect(win.getByTestId('auth-page')).toBeVisible(); // dopo l'uscita non si ricorda più
  });

  test('un utente normale non vede né può usare le funzioni sull\'intero database', async () => {
    await win.getByTestId('login-identifier').fill('luigi');
    await win.getByTestId('login-password').fill('Segreta123');
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('current-user')).toContainText('luigi');
    await win.getByTestId('nav').getByRole('button', { name: 'Impostazioni', exact: true }).click();
    await expect(win.getByTestId('admin-only-note')).toBeVisible();
    for (const id of ['backup-card', 'db-export', 'db-import']) await expect(win.getByTestId(id)).toHaveCount(0);

    // anche chiamando direttamente l'API il processo principale rifiuta
    for (const [method, args] of [['listDatabaseTables', []], ['exportDatabaseCsv', [['user']]], ['getBackupSettings', []], ['runBackupNow', []]] as const) {
      const message = await win.evaluate(
        async ([m, a]) => window.mybudgets.invoke(m as string, a as unknown[]).then(() => 'ACCETTATA', (e: Error) => e.message),
        [method, args],
      );
      expect(message, method).toBe('Funzione riservata agli amministratori');
    }
    // le esportazioni dei propri dati restano disponibili
    const own = await callOn<{ count: number }>(win, 'exportEntityCsv', 'expense');
    expect(own.count).toBe(0);
    await win.getByTestId('logout-button').click();
  });

  test('profilo: il nome utente nell\'intestazione apre la pagina con i dati attuali', async () => {
    await win.getByTestId('login-identifier').fill('mario');
    await win.getByTestId('login-password').fill('Segreta123');
    await win.getByTestId('login-submit').click();
    await win.getByTestId('current-user').click();
    await expect(win.getByTestId('profile-card')).toBeVisible();
    await expect(win.getByTestId('password-card')).toBeVisible();
    await expect(win.getByTestId('profile-username')).toHaveValue('mario');
    await expect(win.getByTestId('profile-fullname')).toHaveValue('Mario Rossi');
    await expect(win.getByTestId('profile-email')).toHaveValue('mario@esempio.it');
    await expect(win.getByTestId('profile-role')).toHaveText('Amministratore');
    await expect(win.getByTestId('profile-save')).toBeDisabled(); // nulla da salvare
  });

  test('profilo: validazione, duplicati e salvataggio che aggiorna l\'intestazione', async () => {
    await win.getByTestId('profile-username').fill('ab');
    await win.getByTestId('profile-save').click();
    await expect(win.getByTestId('profile-card')).toContainText('Il nome utente deve avere da 3 a 50 caratteri');

    await win.getByTestId('profile-username').fill('luigi'); // già usato da un altro utente
    await win.getByTestId('profile-save').click();
    await expect(win.getByTestId('profile-card')).toContainText('Nome utente già in uso');

    await win.getByTestId('profile-username').fill('mario.r');
    await win.getByTestId('profile-fullname').fill('Mario Rossi Jr');
    await win.getByTestId('profile-email').fill('altro@esempio.it'); // email di un altro utente (Luigi)
    await win.getByTestId('profile-save').click();
    await expect(win.getByTestId('profile-card')).toContainText('Email già registrata');

    await win.getByTestId('profile-email').fill('mr@esempio.it');
    await win.getByTestId('profile-save').click();
    await expect(win.getByTestId('profile-info')).toHaveText('Dati salvati.');
    await expect(win.getByTestId('current-user')).toContainText('mario.r'); // intestazione aggiornata
    await expect(win.getByTestId('profile-save')).toBeDisabled();
  });

  test('cambio password: controlli, poi il nuovo accesso funziona e il vecchio no', async () => {
    await win.getByTestId('pw-save').isDisabled(); // nulla compilato
    await win.getByTestId('pw-current').fill('Sbagliata1');
    await win.getByTestId('pw-new').fill('Nuovissima456');
    await win.getByTestId('pw-confirm').fill('Nuovissima456');
    await win.getByTestId('pw-save').click();
    await expect(win.getByTestId('password-card')).toContainText('La password attuale non è corretta');

    await win.getByTestId('pw-current').fill('Segreta123');
    await win.getByTestId('pw-new').fill('corta');
    await win.getByTestId('pw-confirm').fill('corta');
    await win.getByTestId('pw-save').click();
    await expect(win.getByTestId('password-card')).toContainText('almeno 8 caratteri');

    await win.getByTestId('pw-new').fill('Nuovissima456');
    await win.getByTestId('pw-confirm').fill('Diversa4567');
    await win.getByTestId('pw-save').click();
    await expect(win.getByTestId('password-card')).toContainText('non coincidono');

    await win.getByTestId('pw-confirm').fill('Nuovissima456');
    await win.getByTestId('pw-save').click();
    await expect(win.getByTestId('pw-info')).toContainText('Password cambiata');
    await expect(win.getByTestId('pw-current')).toHaveValue(''); // campi svuotati

    await win.getByTestId('logout-button').click();
    await win.getByTestId('login-identifier').fill('mario.r');
    await win.getByTestId('login-password').fill('Segreta123');
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('auth-error')).toHaveText('Nome utente o password non corretti');
    await win.getByTestId('login-password').fill('Nuovissima456');
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('current-user')).toContainText('mario.r');
  });
});

test.describe('account esistenti senza password (database di una versione precedente)', () => {
  let dir: string;
  let inst: ElectronApplication;
  let win: Page;

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'mybudgets-legacy-'));
    // Prepara un database «0.3.0»: utente 3 senza password, con un conto e una spesa
    const dbFile = join(dir, 'legacy.sqlite');
    const db = SqliteDatabase.open(dbFile);
    await runMigrations(db, SQLITE_MIGRATIONS);
    await db.execute("INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (3,'utente3','Utente locale','utente3@localhost','','admin')");
    await db.execute("INSERT INTO `categorygroup` (`id`,`name`,`type`) VALUES (1,'Storico','EXPENSE')");
    await db.execute("INSERT INTO `category` (`id`,`groupID`,`name`) VALUES (1,1,'Vecchia categoria')");
    await db.execute("INSERT INTO `account` (`id`,`userID`,`name`,`currency`) VALUES (1,3,'Conto storico','EUR')");
    await db.execute("INSERT INTO `expense` (`userID`,`categoryID`,`accountID`,`name`,`date`,`amount`,`currency`) VALUES (3,1,1,'Spesa storica',?,5,'EUR')", [today]);
    await db.close();
    ({ instance: inst, win } = await launchApp(dir, { dbFile }));
  });
  test.afterAll(async () => {
    await inst.close();
  });

  test('il login propone di impostare la password e i dati restano dell\'account', async () => {
    await expect(win.getByTestId('login-form')).toBeVisible();
    await expect(win.getByTestId('claim-list')).toContainText('utente3');

    // tentare di entrare senza password spiega cosa fare
    await win.getByTestId('login-identifier').fill('utente3');
    await win.getByTestId('login-password').fill('qualcosa123');
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('auth-error')).toContainText('Imposta password');

    await win.getByTestId('claim-utente3').click();
    await win.getByTestId('claim-password').fill('Nuova1234');
    await win.getByTestId('claim-confirm').fill('Altra12345');
    await win.getByTestId('claim-submit').click();
    await expect(win.getByTestId('auth-error')).toContainText('non coincidono');

    await win.getByTestId('claim-confirm').fill('Nuova1234');
    await win.getByTestId('claim-submit').click();
    await expect(win.getByTestId('current-user')).toHaveText('Utente: utente3 (ID 3)');
    await win.getByTestId('nav').getByRole('button', { name: 'Spese', exact: true }).click();
    await expect(win.getByTestId('manager-expense')).toContainText('Spesa storica');

    await win.getByTestId('logout-button').click();
    await expect(win.getByTestId('claim-list')).toHaveCount(0); // non più reclamabile
    await win.getByTestId('login-identifier').fill('utente3');
    await win.getByTestId('login-password').fill('Nuova1234');
    await win.getByTestId('login-submit').click();
    await expect(win.getByTestId('current-user')).toContainText('utente3');
  });

  test('i dati di default non si sovrappongono a categorie già presenti', async () => {
    const l = await callOn<{ categoryGroups: { name: string }[] }>(win, 'getLookups');
    expect(l.categoryGroups.map((g) => g.name)).toEqual(['Storico']);
  });
});


// ───────────────────────── Backup automatico (F23) ─────────────────────────

test.describe('backup automatico', () => {
  test.describe.configure({ mode: 'serial' });
  let dir: string;
  let backupDir: string;
  let inst: ElectronApplication;
  let win: Page;
  const backups = () => readdirSync(backupDir).filter((n) => /^mybudgets-backup-.*\.sqlite$/.test(n)).sort();
  const open = (name: string) => new BetterSqlite3(join(backupDir, name), { readonly: true });

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'mybudgets-bk-'));
    backupDir = join(dir, 'miei-backup');
    mkdirSync(backupDir);
    ({ instance: inst, win } = await launchApp(dir, { autologin: true }));
  });
  test.afterAll(async () => {
    await inst.close().catch(() => undefined);
  });

  const gotoSettings = () => win.getByTestId('nav').getByRole('button', { name: 'Impostazioni', exact: true }).click();

  test('di partenza: nessuna cartella, casella e pulsante disattivati', async () => {
    await gotoSettings();
    await expect(win.getByTestId('backup-card')).toBeVisible();
    await expect(win.getByTestId('backup-folder')).toContainText('Nessuna cartella impostata');
    await expect(win.getByTestId('backup-enabled')).toBeDisabled();
    await expect(win.getByTestId('backup-run')).toBeDisabled();
  });

  test('si sceglie la cartella e si attiva il backup automatico (le impostazioni restano salvate)', async () => {
    await stubOpenDialog(inst, [backupDir]);
    await win.getByTestId('backup-choose').click();
    await expect(win.getByTestId('backup-folder')).toContainText(backupDir);
    await expect(win.getByTestId('backup-enabled')).toBeEnabled();
    await expect(win.getByTestId('backup-enabled')).not.toBeChecked();
    await win.getByTestId('backup-enabled').check();
    await expect(win.getByTestId('backup-enabled')).toBeChecked();
    const s = await callOn<{ folder: string; enabled: boolean }>(win, 'getBackupSettings');
    expect(s).toMatchObject({ folder: backupDir, enabled: true });
  });

  test('«Esegui backup adesso» crea una copia valida e la mostra nell\'elenco', async () => {
    await win.getByTestId('backup-run').click();
    await expect(win.getByTestId('backup-message')).toContainText('Backup creato: mybudgets-backup-');
    await expect(win.getByTestId('backup-last')).toContainText('manuale');
    await expect(win.getByTestId('backup-last')).toContainText('riuscito');
    await expect(win.getByTestId('backup-list').locator('tbody tr')).toHaveCount(1);
    expect(backups()).toHaveLength(1);
    expect(readdirSync(backupDir)).toHaveLength(1); // nessun file accessorio
    const copy = open(backups()[0]);
    expect((copy.prepare('SELECT username FROM user').get() as { username: string }).username).toBe('utente3');
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    copy.close();
  });

  test('alla chiusura dell\'app con il backup attivo si crea una nuova copia con i dati aggiornati', async () => {
    await callOn(win, 'createEntity', 'account', { name: 'Conto per il backup', currency: 'EUR', start_amount: 10 });
    await new Promise((r) => setTimeout(r, 1100)); // nome file diverso (secondi)
    await inst.close(); // chiusura normale: before-quit esegue il backup
    expect(backups()).toHaveLength(2);
    const newest = open(backups()[1]);
    expect(newest.prepare("SELECT name FROM account").all()).toEqual([{ name: 'Conto per il backup' }]);
    newest.close();
    const oldest = open(backups()[0]);
    expect(oldest.prepare('SELECT name FROM account').all()).toEqual([]); // la prima copia è precedente al dato
    oldest.close();

    ({ instance: inst, win } = await launchApp(dir, { autologin: true })); // riapre: lo stato dell'ultimo backup è visibile
    await gotoSettings();
    await expect(win.getByTestId('backup-last')).toContainText('alla chiusura');
    await expect(win.getByTestId('backup-list').locator('tbody tr')).toHaveCount(2);
    await expect(win.getByTestId('backup-enabled')).toBeChecked();
  });

  test('con il backup disattivato la chiusura non crea copie', async () => {
    await win.getByTestId('backup-enabled').uncheck();
    await expect.poll(async () => (await callOn<{ enabled: boolean }>(win, 'getBackupSettings')).enabled).toBe(false);
    await inst.close();
    expect(backups()).toHaveLength(2);
    ({ instance: inst, win } = await launchApp(dir, { autologin: true }));
  });

  test('rotazione: al massimo 10 copie, le più vecchie sostituite, altri file intatti', async () => {
    for (let n = 1; n <= 10; n++) writeFileSync(join(backupDir, `mybudgets-backup-2025-01-${String(n).padStart(2, '0')}_120000.sqlite`), 'vecchia');
    writeFileSync(join(backupDir, 'note-personali.txt'), 'non toccare');
    await gotoSettings();
    await win.getByTestId('backup-enabled').check();
    await expect.poll(async () => (await callOn<{ enabled: boolean }>(win, 'getBackupSettings')).enabled).toBe(true);
    await inst.close();

    const left = backups();
    expect(left).toHaveLength(10);
    expect(left).not.toContain('mybudgets-backup-2025-01-01_120000.sqlite'); // le più vecchie sono state eliminate
    expect(left).not.toContain('mybudgets-backup-2025-01-03_120000.sqlite');
    expect(left.filter((n) => n.startsWith('mybudgets-backup-2026'))).toHaveLength(3); // le tre copie reali, tutte conservate
    expect(readFileSync(join(backupDir, 'note-personali.txt'), 'utf8')).toBe('non toccare');
    ({ instance: inst, win } = await launchApp(dir, { autologin: true }));
  });

  test('cartella sparita: la chiusura non si blocca e l\'errore si vede alla riapertura', async () => {
    rmSync(backupDir, { recursive: true, force: true });
    await inst.close(); // deve terminare comunque
    ({ instance: inst, win } = await launchApp(dir, { autologin: true }));
    await gotoSettings();
    await expect(win.getByTestId('backup-last')).toContainText('NON riuscito');
    await expect(win.getByTestId('backup-last')).toContainText('non esiste o non è scrivibile');
    // «Esegui backup adesso» mostra l'errore invece di fallire in silenzio
    await win.getByTestId('backup-run').click();
    await expect(win.getByTestId('backup-message')).toContainText('non esiste o non è scrivibile');
    // ricreando la cartella tutto riparte
    mkdirSync(backupDir);
    await win.getByTestId('backup-run').click();
    await expect(win.getByTestId('backup-last')).toContainText('riuscito');
    expect(backups()).toHaveLength(1);
  });
});
