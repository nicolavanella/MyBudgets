import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
    await expect(page.getByTestId('db-import')).toContainText('42');

    await page.getByTestId('db-import-run').click(); // la conferma viene accettata dal gestore dei dialog
    await expect(page.getByTestId('db-import-info')).toContainText('Impossibile sostituire «category»');
    // i dati non sono cambiati
    const l = await call<{ categoryGroups: { name: string }[] }>('getLookups');
    expect(l.categoryGroups.some((g) => g.name === 'Spese-e2e')).toBe(true);
  });
});

test.describe('con i dati reali di categorie (database vuoto)', () => {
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
    await expect(page2.getByTestId('db-import-info')).toContainText('Importazione completata: 46 righe in 2 tabelle');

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
    expect(spese).toHaveLength(25);
    expect(spese.every((o) => o.startsWith('Expense ›'))).toBe(true);
    expect(await countOptions('new-income')).toHaveLength(6);
    expect(await countOptions('new-saving')).toHaveLength(5);
    expect(await countOptions('new-investment')).toHaveLength(6);
  });
});
