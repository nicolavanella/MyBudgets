import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import BetterSqlite3 from 'better-sqlite3';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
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
let yahoo: Server;

/** Data di `n` giorni fa ('AAAA-MM-GG'). */
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/**
 * Yahoo Finance FINTO (server locale): l'app lo usa tramite MYBUDGETS_YAHOO_BASE, così i test non toccano internet.
 *  VWCE.MI → prezzo 130,5 di ieri; OLD.MI → 50,25 di 20 giorni fa (quotazione «vecchia»);
 *  SEMI.PA → 33,1; BAD.MI → errore HTTP 500; qualsiasi altro ticker → 404.
 */
const YAHOO_QUOTES: Record<string, { status?: number; price?: number; date?: string; currency?: string }> = {
  'VWCE.MI': { price: 130.5, date: daysAgo(1) },
  'OLD.MI': { price: 50.25, date: daysAgo(20) },
  'SEMI.PA': { price: 33.1, date: daysAgo(2) },
  'BAD.MI': { status: 500 },
  'BTC-EUR': { price: 41000.25, date: daysAgo(1) }, // Crypto: ticker in euro
  'DOGE-USD': { price: 0.12, date: daysAgo(1), currency: 'USD' }, // quota in dollari: rifiutato
};
function startFakeYahoo(): Promise<string> {
  yahoo = createServer((req, res) => {
    const symbol = decodeURIComponent(/\/v8\/finance\/chart\/([^?]+)/.exec(req.url ?? '')?.[1] ?? '');
    const q = YAHOO_QUOTES[symbol];
    if (!q) { res.writeHead(404).end('{}'); return; }
    if (q.status) { res.writeHead(q.status).end('{}'); return; }
    const ts = Date.parse(`${q.date}T12:00:00Z`) / 1000;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      chart: { error: null, result: [{ meta: { regularMarketPrice: q.price, currency: q.currency ?? 'EUR', fullExchangeName: 'Borsa finta', gmtoffset: 0 }, timestamp: [ts], indicators: { quote: [{ close: [q.price] }] } }] },
    }));
  });
  return new Promise((resolve) => yahoo.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(yahoo.address() as AddressInfo).port}`)));
}
let page: Page;

test.beforeAll(async () => {
  const dir = (tmpDir = mkdtempSync(join(tmpdir(), 'mybudgets-e2e-')));
  const args = ['.']; // package.json -> main: dist/main/main/main.js
  // Come root (container/CI) Chromium richiede --no-sandbox.
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  app = await electron.launch({
    args,
    env: { ...process.env, MYBUDGETS_DB: join(dir, 'e2e.sqlite'), MYBUDGETS_USER_ID: '3', MYBUDGETS_YAHOO_BASE: await startFakeYahoo() },
  });
  page = await app.firstWindow();
  page.on('dialog', (d) => void d.accept()); // conferme di eliminazione
  await page.waitForSelector('[data-testid="nav"]');
});

test.afterAll(async () => {
  await app.close();
  yahoo?.close();
});

/** «Investimenti» ed «ETF» stanno nel sottomenu di «Investimenti ▾»: lo si apre e si sceglie la voce. */
const navTo = async (target: Page, label: string) => {
  if (label === 'Investimenti' || label === 'ETF' || label === 'Crypto') {
    await target.getByTestId('nav-group-investment').click();
    await target.getByRole('menuitem', { name: label, exact: true }).click();
  } else {
    await target.getByTestId('nav').getByRole('button', { name: label, exact: true }).click();
  }
};
const nav = (label: string) => navTo(page, label);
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

test('impostazioni: scheda Info con icona, nome, versione, descrizione, autore, tecnologie, licenza, utente e database', async () => {
  await nav('Impostazioni');
  await expect(page.getByTestId('app-info')).toContainText(`Versione: ${version}`);
  await expect(page.getByTestId('app-name')).toHaveText('MyBudgets');
  await expect(page.getByTestId('app-version')).toHaveText(`Versione: ${version}`);
  await expect(page.getByTestId('app-description')).toContainText('Gestione personale del budget');
  await expect(page.getByTestId('app-author')).toHaveText('Nome');
  const tech = page.getByTestId('app-tech');
  for (const name of ['Electron', 'Chromium', 'Node.js', 'React', 'TypeScript', 'Vite', 'Chart.js', 'better-sqlite3', 'SQLite']) await expect(tech).toContainText(name);
  await expect(tech).toContainText(/Electron \d+\.\d+\.\d+/);
  await expect(tech).toContainText(/React \d+\.\d+\.\d+/);
  await expect(page.getByTestId('app-user')).toContainText('(ID 3)');
  await expect(page.getByTestId('app-db')).toContainText('.sqlite');
  // l'icona si carica davvero
  await expect.poll(() => page.getByTestId('app-icon').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // la licenza è un link che mostra il testo del file LICENSE
  await page.getByTestId('app-license-link').click();
  await expect(page.getByTestId('license-dialog')).toBeVisible();
  await expect(page.getByTestId('license-text')).toContainText('Copyright');
  await page.getByTestId('license-close').click();
  await expect(page.getByTestId('license-dialog')).toHaveCount(0);
  // nessuna traccia di MySQL
  await expect(page.getByTestId('settings-tab-database')).toBeVisible();
  await expect(page.getByRole('tablist')).not.toContainText('MySQL');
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
    await page.getByTestId('settings-tab-csv').click();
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
    await page.getByTestId('settings-tab-csv').click();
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
  test('il filtro Anno parte dal primo anno con una voce e arriva a un anno nel futuro', async () => {
    const current = new Date().getFullYear();
    // una spesa di qualche anno fa: gli anni precedenti compaiono solo se c'è una voce (serve anche ai test seguenti, che scelgono l'anno scorso)
    const l = await call<Lk>('getLookups');
    await call('createEntity', 'expense', { date: `${current - 3}-06-15`, name: 'Voce di qualche anno fa', categoryID: l.categories.find((c) => c.groupType === 'EXPENSE' || c.groupType === 'ANY')!.id, accountID: l.accounts[0].id, amount: 1, currency: 'EUR' });
    const first = Math.min((await call<number | null>('getFirstEntryYear')) ?? current, current);
    expect(first).toBeLessThanOrEqual(current - 3);
    await reopen('Spese');
    const years = page.getByTestId('period-filter').getByLabel('Anno').locator('option');
    await expect(years).toHaveCount(current + 1 - first + 1);
    await expect(years.first()).toHaveText(String(first));
    await expect(years.last()).toHaveText(String(current + 1));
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
    // si attende che il riepilogo sia caricato (le due categorie di prova compaiono) prima di leggere l'ordine
    await expect(page.getByTestId('summary-category')).toContainText(first.name);
    await expect(page.getByTestId('summary-category')).toContainText(last.name);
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
    // si attende il caricamento di entrambe le tabelle prima di confrontare l'ordine
    await expect(page.getByTestId('manager-category').locator('tbody tr')).toHaveCount(l.categories.length);
    await expect(page.getByTestId('manager-categorygroup').locator('tbody tr')).toHaveCount(l.categoryGroups.length);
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

test.describe('sezione ETF (F29)', () => {
  test.describe.configure({ mode: 'serial' });
  const W = 'IE00B4L5Y983'; // nessun ticker noto
  const V = 'IE00BK5BQT80'; // ticker noto: VWCE.MI
  const posRow = (isin: string) => page.locator(`[data-testid="etf-position-row"][data-isin="${isin}"]`);
  const reopenEtf = async () => { await nav('Home'); await nav('ETF'); };
  const opIds = async () => (await call<{ operations: { id: number; operazione: string; broker: string; quantita: number }[] }>('getEtfOverview')).operations;
  type Ov = { recap: { count: number; quantity: number; invested: number; value: number } };

  test('sottomenu: «Investimenti ▾» apre un menu con Investimenti, ETF e Crypto (clic, tastiera, Esc, clic fuori)', async () => {
    const group = page.getByTestId('nav-group-investment');
    const menu = page.getByRole('menu');
    await group.click();
    await expect(menu).toBeVisible();
    await expect(page.getByRole('menuitem')).toHaveText(['Investimenti', 'ETF', 'Crypto']);
    await expect(group).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await group.click();
    await page.getByRole('heading', { level: 1 }).click(); // clic fuori
    await expect(menu).toHaveCount(0);

    // tastiera: freccia giù apre il menu, ancora freccia giù sposta su «ETF», Invio apre la pagina
    await group.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Investimenti' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'ETF' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'ETF', level: 2 })).toBeVisible();
    await expect(group).toHaveClass(/primary/); // il gruppo resta evidenziato
    await expect(menu).toHaveCount(0);

    await group.click();
    await expect(page.getByRole('menuitem', { name: 'ETF' })).toHaveClass(/active/);
    await page.getByRole('menuitem', { name: 'Investimenti' }).click();
    await expect(page.getByRole('heading', { name: 'Investimenti', level: 2 })).toBeVisible();
    await expect(group).toHaveClass(/primary/);
  });

  test('pagina vuota: recap a zero, nessuna posizione, filtro Data su «Tutto» e i tre pulsanti', async () => {
    await nav('ETF');
    await expect(page.getByTestId('etf-recap-count')).toHaveText('0');
    await expect(page.getByTestId('etf-recap-quantity')).toHaveText('0');
    await expect(page.getByTestId('etf-recap-invested')).toContainText('0,00');
    await expect(page.getByTestId('etf-recap-value')).toContainText('0,00');
    await expect(page.getByTestId('etf-positions-empty')).toBeVisible();
    await expect(page.getByTestId('period-filter').getByLabel('Filtro')).toHaveValue('all');
    await expect(page.getByTestId('search-input')).toBeVisible();
    for (const id of ['etf-new', 'etf-update-prices', 'etf-export']) await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByTestId('etf-view-operations')).toHaveAttribute('aria-pressed', 'true');
  });

  test('nuova operazione: ISIN in maiuscolo, anteprima di subtotale e totale, validazione e salvataggio', async () => {
    await page.getByTestId('etf-new').click();
    const form = page.getByTestId('etf-form');
    await expect(page.getByTestId('etf-broker')).toHaveValue('DEGIRO');
    await expect(page.getByTestId('etf-fee')).toHaveValue('1.00');
    await page.getByTestId('etf-isin').fill('ie00b4l5y983');
    await expect(page.getByTestId('etf-isin')).toHaveValue(W);
    await page.getByTestId('etf-titolo').fill('iShares Core MSCI World');
    await page.getByTestId('etf-price').fill('100');
    await page.getByTestId('etf-qty').fill('10');
    await expect(page.getByTestId('etf-subtotal')).toContainText('1.000,00');
    await expect(page.getByTestId('etf-total')).toContainText('1.001,00');
    await page.getByTestId('etf-type').selectOption('VENDITA'); // vendita: totale netto = subtotale − commissione
    await expect(page.getByTestId('etf-total')).toContainText('999,00');
    await expect(form).toContainText('netto incassato');
    await page.getByTestId('etf-type').selectOption('ACQUISTO');
    await expect(page.getByTestId('etf-total')).toContainText('1.001,00');

    await page.getByTestId('etf-isin').fill('XX');
    await page.getByTestId('etf-save').click();
    await expect(page.getByTestId('etf-form-error')).toContainText('ISIN non valido');
    await page.getByTestId('etf-isin').fill(W);
    await page.getByTestId('etf-save').click();
    await expect(form).toHaveCount(0);

    await expect(page.getByTestId('etf-operation-row')).toHaveCount(1);
    await expect(page.getByTestId('etf-operation-row')).toContainText('iShares Core MSCI World');
    await expect(page.getByTestId('etf-operation-row')).toContainText('Acquisto');
    const row = posRow(W);
    await expect(row.getByTestId('etf-position-quantity')).toHaveText('10');
    await expect(row.getByTestId('etf-position-invested')).toContainText('1.001,00');
    await expect(row.getByTestId('etf-position-price')).toContainText('prezzo medio'); // nessuna quotazione
    await expect(row.getByTestId('etf-position-value')).toContainText('1.001,00');
    await expect(row.getByTestId('etf-position-pl')).toContainText('0,00');
    await expect(page.getByTestId('etf-recap-count')).toHaveText('1');
    await expect(page.getByTestId('etf-recap-quantity')).toHaveText('10');
    await expect(page.getByTestId('etf-recap-invested')).toContainText('1.001,00');
  });

  test('broker e tag diversi = posizioni diverse; una vendita riduce quantità e investito', async () => {
    const base = { data_operazione: today, titolo: 'iShares Core MSCI World', isin: W };
    await call('createEtfOperation', { ...base, operazione: 'ACQUISTO', broker: 'Directa', prezzo: 110, quantita: 5, commissione: 2, tags: 'pensione' });
    await call('createEtfOperation', { ...base, operazione: 'VENDITA', broker: 'DEGIRO', prezzo: 120, quantita: 4, commissione: 2 });
    await call('createEtfOperation', { data_operazione: today, operazione: 'ACQUISTO', broker: 'DEGIRO', titolo: 'Vanguard FTSE All-World', isin: V, prezzo: 50, quantita: 20, commissione: 0 });
    await reopenEtf();
    await expect(page.getByTestId('etf-position-row')).toHaveCount(3);
    const degiro = page.locator(`[data-testid="etf-position-row"][data-isin="${W}"]`).filter({ hasText: 'DEGIRO' });
    await expect(degiro.getByTestId('etf-position-quantity')).toHaveText('6'); // 10 − 4
    await expect(degiro.getByTestId('etf-position-invested')).toContainText('523,00'); // 1.001 − 478 (netto della vendita)
    const directa = page.locator(`[data-testid="etf-position-row"][data-isin="${W}"]`).filter({ hasText: 'Directa' });
    await expect(directa).toContainText('pensione');
    await expect(directa.getByTestId('etf-position-invested')).toContainText('552,00');
    // il recap conta gli ETF distinti (2) e somma le quantità: 6 + 5 + 20
    await expect(page.getByTestId('etf-recap-count')).toHaveText('2');
    await expect(page.getByTestId('etf-recap-quantity')).toHaveText('31');
    await expect(page.getByTestId('etf-recap-invested')).toContainText('2.075,00');
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(4);
  });

  test('Aggiorna prezzi: ticker noto, ticker mancante da correggere, errori e salvataggio selettivo', async () => {
    await page.getByTestId('etf-update-prices').click();
    const dlg = page.getByTestId('prices-dialog');
    await expect(dlg.getByTestId(`prices-row-${V}`)).toBeVisible();
    // V ha un ticker noto (VWCE.MI): prezzo recuperato e già selezionato
    await expect(dlg.getByTestId(`prices-symbol-${V}`)).toHaveValue('VWCE.MI');
    await expect(dlg.getByTestId(`prices-status-${V}`)).toContainText('OK');
    await expect(dlg.getByTestId(`prices-price-${V}`)).toHaveValue('130.5');
    await expect(dlg.getByTestId(`prices-date-${V}`)).toHaveValue(daysAgo(1));
    await expect(dlg.getByTestId(`prices-select-${V}`)).toBeChecked();
    // W non ha ticker: segnalato, non selezionato
    await expect(dlg.getByTestId(`prices-status-${W}`)).toContainText('Ticker non configurato');
    await expect(dlg.getByTestId(`prices-select-${W}`)).not.toBeChecked();

    // ticker che dà errore: il messaggio compare e non blocca gli altri
    await dlg.getByTestId(`prices-symbol-${W}`).fill('BAD.MI');
    await dlg.getByTestId('prices-retry').click();
    await expect(dlg.getByTestId(`prices-status-${W}`)).toContainText('HTTP 500');
    await expect(dlg.getByTestId(`prices-status-${V}`)).toContainText('OK');
    // ticker corretto: vecchio di 20 giorni, ma valido
    await dlg.getByTestId(`prices-symbol-${W}`).fill('OLD.MI');
    await dlg.getByTestId('prices-retry').click();
    await expect(dlg.getByTestId(`prices-status-${W}`)).toContainText('OK');
    await expect(dlg.getByTestId(`prices-price-${W}`)).toHaveValue('50.25');
    await expect(dlg.getByTestId(`prices-select-${W}`)).toBeChecked();

    // salvo solo V: W resta senza quotazione
    await dlg.getByTestId(`prices-select-${W}`).uncheck();
    await dlg.getByTestId('prices-save').click();
    await expect(dlg).toHaveCount(0);
    await expect(page.getByTestId('etf-info')).toContainText('Prezzi aggiornati: 1 ETF');
    const v = posRow(V);
    await expect(v.getByTestId('etf-position-price')).toContainText('130,50');
    await expect(v.getByTestId('etf-position-price')).not.toContainText('vecchia');
    await expect(v.getByTestId('etf-position-value')).toContainText('2.610,00'); // 20 × 130,5
    await expect(v.getByTestId('etf-position-pl')).toContainText('1.610,00');
    await expect(v.getByTestId('etf-position-pl')).toContainText('+161,00%');
    await expect(v.getByTestId('etf-position-pl')).toHaveClass(/positive/);
    await expect(posRow(W).first().getByTestId('etf-position-price')).toContainText('prezzo medio');
    await expect(page.getByTestId('etf-recap-value')).toContainText('3.685,00'); // 523 + 552 (stimati) + 2.610
  });

  test('il ticker salvato resta in etf_price e una quotazione vecchia è segnalata; P/L negativo in rosso', async () => {
    await page.getByTestId('etf-update-prices').click();
    const dlg = page.getByTestId('prices-dialog');
    await expect(dlg.getByTestId(`prices-row-${W}`)).toBeVisible();
    await dlg.getByTestId(`prices-symbol-${W}`).fill('OLD.MI');
    await dlg.getByTestId('prices-retry').click();
    await expect(dlg.getByTestId(`prices-status-${W}`)).toContainText('OK');
    await dlg.getByTestId('prices-select-' + V).uncheck();
    await dlg.getByTestId('prices-save').click();
    await expect(dlg).toHaveCount(0);

    const world = page.locator(`[data-testid="etf-position-row"][data-isin="${W}"]`).filter({ hasText: 'DEGIRO' });
    await expect(world.getByTestId('etf-position-price')).toContainText('50,25');
    await expect(world.getByTestId('etf-position-price')).toContainText('vecchia'); // 20 giorni
    await expect(world.getByTestId('etf-position-value')).toContainText('301,50'); // 6 × 50,25
    await expect(world.getByTestId('etf-position-pl')).toContainText('-221,50');
    await expect(world.getByTestId('etf-position-pl')).toHaveClass(/negative/);
    await expect(world).toContainText('OLD.MI'); // il ticker è mostrato sotto l'ISIN

    // riaprendo il dialogo il ticker è già lì (salvato in etf_price.symbol), senza digitarlo di nuovo
    await page.getByTestId('etf-update-prices').click();
    await expect(page.getByTestId(`prices-symbol-${W}`)).toHaveValue('OLD.MI');
    await page.getByTestId('prices-cancel').click();
  });

  test('un prezzo si può inserire a mano e un ticker si può salvare senza prezzo', async () => {
    await page.getByTestId('etf-update-prices').click();
    const dlg = page.getByTestId('prices-dialog');
    await expect(dlg.getByTestId(`prices-row-${V}`)).toBeVisible();
    await dlg.getByTestId(`prices-price-${V}`).fill('140,5'.replace(',', '.'));
    await dlg.getByTestId(`prices-date-${V}`).fill(daysAgo(0));
    await dlg.getByTestId(`prices-select-${W}`).uncheck();
    await dlg.getByTestId('prices-save').click();
    await expect(page.getByTestId('etf-info')).toContainText('Prezzi aggiornati: 1 ETF');
    await expect(posRow(V).getByTestId('etf-position-price')).toContainText('140,50');
    await expect(posRow(V).getByTestId('etf-position-value')).toContainText('2.810,00');

    // data mancante con un prezzo: errore chiaro nel dialogo
    await page.getByTestId('etf-update-prices').click();
    await expect(page.getByTestId(`prices-row-${V}`)).toBeVisible();
    await page.getByTestId(`prices-date-${V}`).fill('');
    await page.getByTestId('prices-save').click();
    await expect(page.getByTestId('prices-error')).toContainText('data della quotazione non valida');
    await page.getByTestId('prices-cancel').click();
  });

  test('vista «Raggruppate»: gruppi espandibili con le loro operazioni', async () => {
    await page.getByTestId('etf-view-groups').click();
    await expect(page.getByTestId('etf-view-groups')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('etf-group-row')).toHaveCount(3);
    const first = page.locator(`[data-testid="etf-group-row"][data-isin="${W}"]`).filter({ hasText: 'DEGIRO' });
    await expect(first).toContainText('6'); // quantità del gruppo
    await expect(page.getByTestId('etf-nested-row')).toHaveCount(0);
    await first.click();
    await expect(page.getByTestId('etf-nested-row')).toHaveCount(2); // un acquisto e una vendita
    await expect(page.getByTestId('etf-nested-row').nth(1)).toContainText('Vendita');
    await expect(page.getByTestId('etf-nested-row').nth(1)).toContainText('−'); // le vendite sono negative
    await first.click();
    await expect(page.getByTestId('etf-nested-row')).toHaveCount(0);
    await page.getByTestId('etf-view-operations').click();
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(4);
  });

  test('modifica e cancellazione delle operazioni (anche dalla vista raggruppata)', async () => {
    const ops = await opIds();
    const sale = ops.find((o) => o.operazione === 'VENDITA')!;
    await page.getByTestId(`etf-edit-${sale.id}`).click();
    await expect(page.getByTestId('etf-qty')).toHaveValue('4');
    await expect(page.getByTestId('etf-form')).toContainText('Modifica operazione ETF');
    await page.getByTestId('etf-qty').fill('2');
    await page.getByTestId('etf-save').click();
    await expect(page.getByTestId('etf-form')).toHaveCount(0);
    const degiro = page.locator(`[data-testid="etf-position-row"][data-isin="${W}"]`).filter({ hasText: 'DEGIRO' });
    await expect(degiro.getByTestId('etf-position-quantity')).toHaveText('8'); // 10 − 2

    // elimina dalla vista raggruppata
    const directa = ops.find((o) => o.broker === 'Directa')!;
    await page.getByTestId('etf-view-groups').click();
    await page.locator('[data-testid="etf-group-row"]').filter({ hasText: 'Directa' }).click();
    await page.getByTestId(`etf-delete-${directa.id}`).click(); // la conferma è accettata dal gestore dei dialog
    await expect(page.getByTestId('etf-group-row')).toHaveCount(2);
    await page.getByTestId('etf-view-operations').click();
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(3);
    expect((await call<Ov>('getEtfOverview')).recap.count).toBe(2);
  });

  test('filtro Data e ricerca restringono recap, posizioni e operazioni', async () => {
    const filter = page.getByTestId('period-filter');
    const search = page.getByTestId('search-input');
    await filter.getByLabel('Filtro').selectOption('year');
    await filter.getByLabel('Anno').selectOption(String(new Date().getFullYear() + 1));
    await expect(page.getByTestId('etf-positions-empty')).toBeVisible();
    await expect(page.getByTestId('etf-recap-count')).toHaveText('0');
    await filter.getByLabel('Anno').selectOption(String(new Date().getFullYear()));
    await expect(page.getByTestId('etf-recap-count')).toHaveText('2');
    await filter.getByLabel('Filtro').selectOption('all');

    await search.fill('vanguard'); // strumento
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(1);
    await expect(page.getByTestId('etf-position-row')).toHaveCount(1);
    await expect(page.getByTestId('etf-recap-count')).toHaveText('1');
    await expect(page.getByTestId('etf-recap-quantity')).toHaveText('20');
    await expect(page.getByTestId('etf-search-count')).toHaveText('1 operazione trovata per «vanguard»');
    await search.fill('VENDITA'); // tipo di operazione, senza maiuscole
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(1);
    await search.fill('degiro vanguard'); // più parole in AND
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(1);
    await search.fill('IE00B4L5Y983'); // ISIN
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(2);
    const [y, m, d] = today.split('-');
    await search.fill(`${d}/${m}/${y} directa`);
    await expect(page.getByTestId('etf-search-count')).toContainText('Nessun risultato'); // la Directa è stata eliminata
    await page.getByTestId('search-clear').click();
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(3);
    await expect(page.getByTestId('etf-search-count')).toHaveCount(0);
  });

  test('Esporta CSV segue la vista scelta, il filtro e la ricerca', async () => {
    const out = join(tmpDir, 'etf.csv');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, out);

    await page.getByTestId('etf-export').click();
    await expect(page.getByTestId('etf-info')).toContainText('CSV salvato: 3 righe');
    let [head, ...lines] = readFileSync(out, 'utf8').replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(head).toBe('id,data_operazione,operazione,broker,titolo,isin,prezzo,quantita,sub_totale,cambio,commissione,totale,tags');
    expect(lines).toHaveLength(3);

    await page.getByTestId('search-input').fill('vanguard');
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(1); // l'esportazione usa ciò che si vede
    await page.getByTestId('etf-export').click();
    await expect(page.getByTestId('etf-info')).toContainText('CSV salvato: 1 riga');
    [head, ...lines] = readFileSync(out, 'utf8').replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Vanguard FTSE All-World');

    await page.getByTestId('search-clear').click();
    await expect(page.getByTestId('etf-operation-row')).toHaveCount(3);
    await page.getByTestId('etf-view-groups').click();
    await page.getByTestId('etf-export').click();
    await expect(page.getByTestId('etf-info')).toContainText('CSV salvato: 2 righe');
    [head, ...lines] = readFileSync(out, 'utf8').replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(head).toBe('isin,titolo,broker,tags,quantita,investito,commissioni,prezzo_medio,prezzo,data_prezzo,stato_prezzo,valore,pl,pl_percentuale,operazioni');
    expect(lines).toHaveLength(2);
    await page.getByTestId('etf-view-operations').click();
  });

  test('le colonne della tabella delle posizioni si ordinano; la tabella ha l\'altezza di 10 righe', async () => {
    await page.getByTestId('etf-positions').getByTestId('sort-quantity').click();
    const qty = await page.getByTestId('etf-position-quantity').allInnerTexts();
    expect(qty.map(Number)).toEqual([...qty.map(Number)].sort((a, b) => a - b));
    await page.getByTestId('etf-positions').getByTestId('sort-quantity').click();
    const desc = (await page.getByTestId('etf-position-quantity').allInnerTexts()).map(Number);
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
    await expect(page.getByTestId('etf-positions').locator('.table-scroll')).toBeVisible();
    await expect(page.getByTestId('etf-operations').locator('.table-scroll')).toBeVisible();
  });
});

test.describe('novità 0.8.0: conti predefiniti, completamento, grafici ETF e Crypto (F31-F34)', () => {
  test.describe.configure({ mode: 'serial' });
  type Lk = { accounts: { id: number; name: string }[]; categories: { id: number; name: string; groupType: string }[] };
  let spesaAccount = 0;
  let entrataAccount = 0;
  let catA = 0;
  let catB = 0;
  let catIncome = 0;

  test('conti predefiniti: Spese, Entrate, Risparmi e Investimenti preselezionano il proprio conto; la tabella Conti non mostra flag, IBAN e BIC/SWIFT', async () => {
    const mk = (name: string, flags: Record<string, boolean>) =>
      call<{ id: number }>('createEntity', 'account', { name, currency: 'EUR', start_amount: 0, ...flags });
    spesaAccount = (await mk('Conto Spese 080', { isDefaultExpense: true })).id;
    entrataAccount = (await mk('Conto Entrate 080', { isDefaultIncome: true })).id;

    await nav('Conti');
    const accounts = page.getByTestId('manager-account');
    await expect(accounts.getByRole('row', { name: /Conto Spese 080/ })).toBeVisible();
    await expect(accounts).not.toContainText('✓');
    for (const hidden of ['IBAN', 'BIC/SWIFT', 'Predefinito']) await expect(accounts.getByRole('columnheader', { name: new RegExp(hidden) })).toHaveCount(0);
    // i flag stanno nel form del conto (quattro), con quello delle spese già spuntato
    await accounts.getByRole('row', { name: /Conto Spese 080/ }).getByTitle('Modifica', { exact: true }).click();
    const accountForm = page.getByTestId('entity-form');
    await expect(accountForm.getByTestId('account-type-useForExpense')).toHaveValue('default');
    await expect(accountForm.getByTestId('account-type-useForIncome')).toHaveValue('used');
    await expect(accountForm.getByTestId('account-type-useForSaving')).toHaveValue('used');
    await expect(accountForm.getByTestId('account-type-useForInvestment')).toHaveValue('used');
    await expect(accountForm.getByLabel('IBAN')).toBeVisible();
    await page.getByRole('button', { name: 'Annulla' }).click();

    const investAccount = (await mk('Conto Invest 090', { isDefaultInvestment: true, isDefaultSaving: true })).id;
    await nav('Risparmi');
    await page.getByTestId('new-saving').click();
    await expect(page.getByTestId('entity-form').getByLabel('Conto')).toHaveValue(String(investAccount));
    await page.getByRole('button', { name: 'Annulla' }).click();
    await nav('Investimenti');
    await page.getByTestId('new-investment').click();
    await expect(page.getByTestId('entity-form').getByLabel('Conto')).toHaveValue(String(investAccount));
    await page.getByRole('button', { name: 'Annulla' }).click();

    await nav('Spese');
    await page.getByTestId('new-expense').click();
    await expect(page.getByTestId('entity-form').getByLabel('Conto')).toHaveValue(String(spesaAccount));
    await page.getByRole('button', { name: 'Annulla' }).click();

    await nav('Entrate');
    await page.getByTestId('new-income').click();
    await expect(page.getByTestId('entity-form').getByLabel('Conto')).toHaveValue(String(entrataAccount));
    await page.getByRole('button', { name: 'Annulla' }).click();

    // impostare un nuovo predefinito per le spese toglie il flag al precedente
    const second = (await mk('Altro conto spese 080', { isDefaultExpense: true })).id;
    const rows = await call<{ id: number; isDefaultExpense: number; isDefaultIncome: number }[]>('listEntities', 'account');
    expect(rows.filter((r) => r.isDefaultExpense === 1).map((r) => r.id)).toEqual([second]);
    expect(rows.filter((r) => r.isDefaultIncome === 1).map((r) => r.id)).toEqual([entrataAccount]);
    await call('deleteEntity', 'account', second);
    await call('updateEntity', 'account', spesaAccount, { isDefaultExpense: true });
  });

  test('Nuova spesa: Nome e Descrizione si completano dalle voci già presenti e la Categoria viene suggerita', async () => {
    const l = await call<Lk>('getLookups');
    const expenseCats = l.categories.filter((c) => c.groupType === 'EXPENSE' || c.groupType === 'ANY');
    [catA, catB] = [expenseCats[0].id, expenseCats[1].id];
    catIncome = l.categories.find((c) => c.groupType === 'INCOME')!.id;
    const exp = (name: string, description: string, categoryID: number, date: string) =>
      call('createEntity', 'expense', { date, name, description, categoryID, accountID: spesaAccount, amount: 2, currency: 'EUR' });
    await exp('Espresso unico', 'Colazione fuori', catA, '2026-01-05');
    await exp('Espresso unico', 'Colazione fuori', catA, '2026-01-06');
    await exp('Espresso unico', 'Pausa pranzo', catB, '2026-01-07');

    await nav('Spese');
    await page.getByTestId('new-expense').click();
    const form = page.getByTestId('entity-form');
    await form.getByTestId('field-name').fill('espresso');
    const options = form.getByTestId('field-name-option');
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText('Espresso unico');
    await options.first().click();
    await expect(form.getByTestId('field-name')).toHaveValue('Espresso unico');
    await expect(form.getByTestId('field-description')).toHaveValue('Pausa pranzo'); // dell'ultima voce con quel nome
    await expect(form.getByLabel('Categoria')).toHaveValue(String(catA)); // la più usata
    await expect(form.getByTestId('suggest-note')).toBeVisible();
    await expect(form.getByTestId('field-name-list')).toHaveCount(0); // menu chiuso dopo la scelta

    // la categoria scelta a mano non viene sovrascritta
    await form.getByTestId('field-name').fill('');
    await form.getByLabel('Categoria').selectOption(String(catB));
    await form.getByTestId('field-name').fill('Espresso unico');
    await expect(form.getByLabel('Categoria')).toHaveValue(String(catB));

    // descrizione: completamento dalle descrizioni già usate
    await form.getByTestId('field-description').fill('colazione fu');
    await expect(form.getByTestId('field-description-option')).toHaveText(['Colazione fuori' + 'Espresso unico']);
    await form.getByTestId('field-description').press('ArrowDown');
    await form.getByTestId('field-description').press('Enter'); // sceglie la voce evidenziata, non invia il form
    await expect(form.getByTestId('field-description')).toHaveValue('Colazione fuori');
    await expect(form).toBeVisible();

    // un nome nuovo non propone nulla e non tocca i campi
    await form.getByTestId('field-name').fill('Zzz nuovo');
    await expect(form.getByTestId('field-name-list')).toHaveCount(0);
    await page.getByRole('button', { name: 'Annulla' }).click();
  });

  test('Nuova spesa: Esc chiude solo il menu; in modifica non si propongono categoria e descrizione', async () => {
    await nav('Spese');
    await page.getByTestId('new-expense').click();
    const form = page.getByTestId('entity-form');
    await form.getByTestId('field-name').fill('espre');
    await expect(form.getByTestId('field-name-list')).toBeVisible();
    await form.getByTestId('field-name').press('Escape');
    await expect(form.getByTestId('field-name-list')).toHaveCount(0);
    await expect(form).toBeVisible();
    await page.getByRole('button', { name: 'Annulla' }).click();

    // in modifica il completamento resta, ma i campi esistenti non vengono cambiati scegliendo un nome
    await call('createEntity', 'expense', { date: today, name: 'Voce da modificare', categoryID: catB, accountID: spesaAccount, amount: 3, currency: 'EUR' });
    await nav('Home');
    await nav('Spese');
    await page.getByTestId('manager-expense').getByTitle('Modifica', { exact: true }).first().click();
    const edit = page.getByTestId('entity-form');
    const before = await edit.getByLabel('Categoria').inputValue();
    await edit.getByTestId('field-name').fill('Espresso unico');
    await expect(edit.getByLabel('Categoria')).toHaveValue(before);
    await expect(edit.getByTestId('suggest-note')).toHaveCount(0);
    await page.getByRole('button', { name: 'Annulla' }).click();
  });

  test('Nuova entrata: completamento e categoria suggerita come nelle spese, con un conto predefinito diverso', async () => {
    await call('createEntity', 'income', { date: '2026-01-10', name: 'Bonus unico 080', description: 'Mensilità', categoryID: catIncome, accountID: entrataAccount, amount: 1000, currency: 'EUR' });
    await nav('Entrate');
    await page.getByTestId('new-income').click();
    const form = page.getByTestId('entity-form');
    await expect(form.getByLabel('Conto')).toHaveValue(String(entrataAccount));
    await form.getByTestId('field-name').fill('bonus unico');
    await form.getByTestId('field-name-option').first().click();
    await expect(form.getByTestId('field-description')).toHaveValue('Mensilità');
    await expect(form.getByLabel('Categoria')).toHaveValue(String(catIncome));
    await page.getByRole('button', { name: 'Annulla' }).click();
  });

  test('ETF: grafico a barre (investito e valore) e torta per tag; vuoti se non ci sono posizioni', async () => {
    const op = (titolo: string, isin: string, tags: string, prezzo: number) =>
      call('createEtfOperation', { data_operazione: '2026-02-01', operazione: 'ACQUISTO', broker: 'GRAFICI', titolo, isin, prezzo, quantita: 10, commissione: 0, tags });
    await op('Fondo Grafici A', 'IE00B3RBWM25', 'Azioni, Globale', 100);
    await op('Fondo Grafici B', 'IE00B1FZS350', 'Obbligazioni', 50);

    await nav('ETF');
    const bars = page.getByTestId('etf-chart-bars');
    const pie = page.getByTestId('etf-chart-tags');
    await expect(bars.locator('canvas')).toBeVisible();
    await expect(pie.locator('canvas')).toBeVisible();
    const barColors = JSON.parse((await bars.getAttribute('data-colors')) ?? '[]') as string[];
    expect(barColors).toEqual(['#94a3b8', '#10b981']); // investito, valore attuale
    const pieColors = JSON.parse((await pie.getAttribute('data-colors')) ?? '[]') as string[];
    expect(pieColors.length).toBeGreaterThanOrEqual(3); // almeno Azioni, Globale, Obbligazioni

    // i grafici seguono la ricerca: solo il fondo con tag Obbligazioni → una barra, una fetta
    await page.getByTestId('search-input').fill('Obbligazioni');
    await expect(page.getByTestId('etf-position-row')).toHaveCount(1);
    await expect.poll(async () => JSON.parse((await pie.getAttribute('data-colors')) ?? '[]').length).toBe(1);

    await page.getByTestId('search-input').fill('zzz-nessun-risultato');
    await expect(page.getByTestId('etf-chart-bars-empty')).toBeVisible();
    await expect(page.getByTestId('etf-chart-tags-empty')).toBeVisible();
    await page.getByTestId('search-input').fill('');
  });

  test('Crypto: pagina vuota, nuova operazione con anteprima, validazione e posizione', async () => {
    await nav('Crypto');
    await expect(page.getByRole('heading', { name: 'Crypto', level: 2 })).toBeVisible();
    await expect(page.getByTestId('crypto-recap-count')).toHaveText('0');
    await expect(page.getByTestId('crypto-positions-empty')).toBeVisible();
    await expect(page.getByTestId('period-filter').getByLabel('Filtro')).toHaveValue('all');
    for (const id of ['crypto-new', 'crypto-update-prices', 'crypto-export']) await expect(page.getByTestId(id)).toBeVisible();

    await page.getByTestId('crypto-new').click();
    const form = page.getByTestId('crypto-form');
    await page.getByTestId('crypto-save').click(); // campi obbligatori vuoti
    await expect(page.getByTestId('crypto-form-error')).toContainText('obbligatorio');
    await page.getByTestId('crypto-symbol').fill('btc');
    await expect(page.getByTestId('crypto-symbol')).toHaveValue('BTC');
    await page.getByTestId('crypto-name').fill('Bitcoin');
    await page.getByTestId('crypto-platform').fill('Binance');
    await page.getByTestId('crypto-price').fill('40000');
    await page.getByTestId('crypto-qty').fill('0.5');
    await page.getByTestId('crypto-fee').fill('10');
    await expect(page.getByTestId('crypto-subtotal')).toContainText('20.000,00');
    await expect(page.getByTestId('crypto-total')).toContainText('20.010,00');
    await page.getByTestId('crypto-type').selectOption('SELL');
    await expect(page.getByTestId('crypto-total')).toContainText('19.990,00');
    await page.getByTestId('crypto-type').selectOption('BUY');
    await page.getByTestId('crypto-save').click();
    await expect(form).toHaveCount(0);

    const row = page.locator('[data-testid="crypto-position-row"][data-symbol="BTC"]');
    await expect(row.getByTestId('crypto-position-quantity')).toHaveText('0,5');
    await expect(row.getByTestId('crypto-position-invested')).toContainText('20.010,00');
    await expect(row.getByTestId('crypto-position-price')).toContainText('prezzo medio');
    await expect(page.getByTestId('crypto-recap-count')).toHaveText('1');
    await expect(page.getByTestId('crypto-recap-invested')).toContainText('20.010,00');
    await expect(page.getByTestId('crypto-operation-row')).toHaveCount(1);

    // un simbolo già usato propone nome e piattaforma
    await page.getByTestId('crypto-new').click();
    await page.getByTestId('crypto-symbol').fill('BTC');
    await expect(page.getByTestId('crypto-name')).toHaveValue('Bitcoin');
    await expect(page.getByTestId('crypto-platform')).toHaveValue('Binance');
    await page.getByRole('button', { name: 'Annulla' }).click();
  });

  test('Crypto: Aggiorna prezzi (ticker in euro proposto, ticker in dollari rifiutato) e valore della posizione', async () => {
    await call('createCryptoOperation', { date: '2026-02-01', operation: 'BUY', platform: 'Kraken', name: 'Dogecoin', symbol: 'DOGE', price: 0.1, quantity: 1000, fee: 0 });
    await nav('Home');
    await nav('Crypto');
    await page.getByTestId('crypto-update-prices').click();
    const dlg = page.getByTestId('prices-dialog');
    await expect(dlg.getByTestId('prices-row-BTC')).toBeVisible();
    await expect(dlg.getByTestId('prices-symbol-BTC')).toHaveValue('BTC-EUR');
    await expect(dlg.getByTestId('prices-status-BTC')).toContainText('OK');
    await expect(dlg.getByTestId('prices-price-BTC')).toHaveValue('41000.25');
    await expect(dlg.getByTestId('prices-select-BTC')).toBeChecked();
    // DOGE-EUR non esiste nel servizio finto: errore; DOGE-USD quota in dollari: rifiutato
    await expect(dlg.getByTestId('prices-select-DOGE')).not.toBeChecked();
    await dlg.getByTestId('prices-symbol-DOGE').fill('DOGE-USD');
    await dlg.getByTestId('prices-retry').click();
    await expect(dlg.getByTestId('prices-status-DOGE')).toContainText('USD');
    await expect(dlg.getByTestId('prices-select-DOGE')).not.toBeChecked();

    await dlg.getByTestId('prices-save').click();
    await expect(dlg).toHaveCount(0);
    await expect(page.getByTestId('crypto-info')).toContainText('Prezzi aggiornati: 1 crypto');
    const btc = page.locator('[data-testid="crypto-position-row"][data-symbol="BTC"]');
    await expect(btc.getByTestId('crypto-position-price')).toContainText('41.000,25');
    await expect(btc.getByTestId('crypto-position-price')).not.toContainText('prezzo medio');
    await expect(btc.getByTestId('crypto-position-value')).toContainText('20.500,13'); // 0,5 × 41.000,25
    await expect(btc.getByTestId('crypto-position-pl')).toHaveClass(/positive/);
    await expect(btc.getByTestId('crypto-position-pl')).toContainText('490,13');
    const doge = page.locator('[data-testid="crypto-position-row"][data-symbol="DOGE"]');
    await expect(doge.getByTestId('crypto-position-price')).toContainText('prezzo medio');
  });

  test('Crypto: una vendita chiude la posizione; vista Raggruppate, ricerca ed eliminazione', async () => {
    await call('createCryptoOperation', { date: '2026-03-01', operation: 'SELL', platform: 'Binance', name: 'Bitcoin', symbol: 'BTC', price: 42000, quantity: 0.5, fee: 5 });
    await nav('Home');
    await nav('Crypto');
    await expect(page.locator('[data-testid="crypto-position-row"][data-symbol="BTC"]')).toHaveCount(0); // chiusa
    await expect(page.locator('[data-testid="crypto-position-row"][data-symbol="DOGE"]')).toHaveCount(1);

    await page.getByTestId('crypto-view-groups').click();
    const group = page.locator('[data-testid="crypto-group-row"][data-symbol="BTC"]');
    await expect(group).toHaveCount(1);
    await group.click();
    await expect(page.getByTestId('crypto-nested-row')).toHaveCount(2);

    await page.getByTestId('search-input').fill('kraken');
    await expect(page.getByTestId('crypto-search-count')).toContainText('1 operazione trovata');
    await expect(page.getByTestId('crypto-group-row')).toHaveCount(1);
    await page.getByTestId('search-input').fill('');

    await page.getByTestId('crypto-view-operations').click();
    const before = await page.getByTestId('crypto-operation-row').count();
    await page.getByTestId('crypto-operation-row').first().getByTitle('Elimina').click(); // la conferma è accettata dal gestore dei dialog
    await expect(page.getByTestId('crypto-operation-row')).toHaveCount(before - 1);
  });
});

test.describe('novità 0.9.0: colonne, Risparmi/Investimenti, grafici Crypto, Recap e Patrimonio (F35-F36)', () => {
  test.describe.configure({ mode: 'serial' });

  test('Entrate: Note e Tag nascoste di default; il menu Colonne le mostra e la scelta resta dopo aver cambiato pagina', async () => {
    await nav('Entrate');
    const table = page.getByTestId('manager-income');
    await expect(table.getByRole('columnheader', { name: 'Conto', exact: true })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Note', exact: true })).toHaveCount(0);
    await expect(table.getByRole('columnheader', { name: 'Tag', exact: true })).toHaveCount(0);

    await page.getByTestId('columns-picker').click();
    await expect(page.getByTestId('column-toggle-notes')).not.toBeChecked();
    await expect(page.getByTestId('column-toggle-tags')).not.toBeChecked();
    await expect(page.getByTestId('column-toggle-name')).toHaveCount(0); // colonne che identificano la riga: sempre visibili
    await expect(page.getByTestId('column-toggle-date')).toHaveCount(0);
    await page.getByTestId('column-toggle-notes').check();
    await expect(table.getByRole('columnheader', { name: 'Note', exact: true })).toBeVisible();
    await page.getByTestId('column-toggle-description').uncheck();
    await expect(table.getByRole('columnheader', { name: 'Descrizione', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('columns-picker')).toContainText('2 nascoste'); // Tag e Descrizione
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('columns-menu')).toHaveCount(0);

    // la scelta è salvata per utente: resta cambiando pagina
    await nav('Home');
    await nav('Entrate');
    await expect(table.getByRole('columnheader', { name: 'Note', exact: true })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Descrizione', exact: true })).toHaveCount(0);
    await expect(table.getByRole('columnheader', { name: 'Tag', exact: true })).toHaveCount(0);

    // «Ripristina predefinite»
    await page.getByTestId('columns-picker').click();
    await page.getByTestId('columns-reset').click();
    await expect(table.getByRole('columnheader', { name: 'Descrizione', exact: true })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Note', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('Spese, Risparmi e Investimenti: tutte le colonne visibili di default e nascondibili; il clic fuori chiude il menu', async () => {
    for (const [label, entity, column, header] of [
      ['Spese', 'expense', 'tags', 'Tag'], ['Risparmi', 'saving', 'targetAmount', 'Obiettivo'], ['Investimenti', 'investment', 'type', 'Tipo'],
    ] as const) {
      await nav(label);
      const table = page.getByTestId(`manager-${entity}`);
      await page.getByTestId('columns-picker').click();
      const toggle = page.getByTestId(`column-toggle-${column}`);
      await expect(toggle).toBeChecked();
      const before = await table.getByRole('columnheader').count();
      await toggle.uncheck();
      await expect(table.getByRole('columnheader')).toHaveCount(before - 1);
      await page.getByTestId('columns-reset').click();
      await expect(table.getByRole('columnheader')).toHaveCount(before);
      await page.getByText(header, { exact: false }).first().click({ position: { x: 1, y: 1 }, trial: true }).catch(() => undefined);
      await page.locator('h2').click(); // clic fuori
      await expect(page.getByTestId('columns-menu')).toHaveCount(0);
    }
  });

  test('ETF: i grafici stanno sotto «Operazioni ETF»; il menu Colonne nasconde colonne di Posizioni e Operazioni', async () => {
    await nav('ETF');
    const ops = await page.getByTestId('etf-operations').boundingBox();
    const charts = await page.getByTestId('etf-charts').boundingBox();
    const positions = await page.getByTestId('etf-positions').boundingBox();
    expect(ops && charts && positions).toBeTruthy();
    expect(charts!.y).toBeGreaterThanOrEqual(ops!.y + ops!.height - 1);
    expect(ops!.y).toBeGreaterThan(positions!.y);

    const positionsCard = page.getByTestId('etf-positions');
    await expect(positionsCard.getByRole('columnheader', { name: 'Tags' })).toBeVisible();
    await page.getByTestId('columns-picker').click();
    await page.getByTestId('column-toggle-positions.tags').uncheck();
    await page.getByTestId('column-toggle-operations.fx').uncheck();
    await page.keyboard.press('Escape');
    await expect(positionsCard.getByRole('columnheader', { name: 'Tags' })).toHaveCount(0);
    await expect(page.getByTestId('etf-operations-table').getByRole('columnheader', { name: 'Cambio' })).toHaveCount(0);
    await expect(page.getByTestId('etf-operations-table').getByRole('columnheader', { name: 'Tags' })).toBeVisible(); // l'altra tabella non cambia
    await expect(page.getByTestId('etf-position-row').first().locator('td')).toHaveCount(7);
    await page.getByTestId('etf-view-groups').click(); // la vista Raggruppate ha le sue colonne
    await expect(page.getByTestId('etf-groups-table').getByRole('columnheader', { name: 'Tags' })).toBeVisible();
    await page.getByTestId('etf-view-operations').click();
    await page.getByTestId('columns-picker').click();
    await page.getByTestId('columns-reset').click();
    await page.keyboard.press('Escape');
    await expect(positionsCard.getByRole('columnheader', { name: 'Tags' })).toBeVisible();
  });

  test('Crypto: grafici sotto le operazioni (barre e torta per crypto/per tag) e colonne nascondibili', async () => {
    await call('createCryptoOperation', { date: '2026-04-01', operation: 'BUY', platform: 'Ledger', name: 'Ether', symbol: 'ETH', price: 2000, quantity: 0.1, fee: 0, tags: 'Defi, Core' });
    await nav('Home');
    await nav('Crypto');
    const ops = await page.getByTestId('crypto-operations').boundingBox();
    const charts = await page.getByTestId('crypto-charts').boundingBox();
    expect(charts!.y).toBeGreaterThanOrEqual(ops!.y + ops!.height - 1);
    const bars = page.getByTestId('crypto-chart-bars');
    const pie = page.getByTestId('crypto-chart-tags');
    await expect(bars.locator('canvas')).toBeVisible();
    await expect(pie.locator('canvas')).toBeVisible();
    expect(JSON.parse((await bars.getAttribute('data-colors')) ?? '[]')).toEqual(['#94a3b8', '#10b981']);
    await expect(page.getByTestId('crypto-chart-tags-card')).toContainText('Distribuzione per crypto');
    // attese ricavate dalle posizioni aperte (i test precedenti lasciano altre crypto): una fetta per moneta, una per tag
    const open = (await call<{ positions: { symbol: string; tags: string; quantity: number }[] }>('getCryptoOverview')).positions.filter((p) => p.quantity > 0);
    expect(open.some((p) => p.symbol === 'ETH')).toBe(true);
    const bySymbol = JSON.parse((await pie.getAttribute('data-colors')) ?? '[]') as string[];
    expect(bySymbol.length).toBe(new Set(open.map((p) => p.symbol)).size);
    await page.getByTestId('crypto-pie-tag').click();
    await expect(page.getByTestId('crypto-chart-tags-card')).toContainText('Distribuzione per tag');
    const tagLabels = new Set(open.flatMap((p) => (p.tags.split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean).length ? p.tags.split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean) : ['senza tag'])));
    await expect.poll(async () => (JSON.parse((await pie.getAttribute('data-colors')) ?? '[]') as string[]).length).toBe(tagLabels.size);
    expect(tagLabels.has('defi') && tagLabels.has('core')).toBe(true);
    await page.getByTestId('search-input').fill('zzz-nessun-risultato');
    await expect(page.getByTestId('crypto-chart-bars-empty')).toBeVisible();
    await expect(page.getByTestId('crypto-chart-tags-empty')).toBeVisible();
    await page.getByTestId('search-input').fill('');

    await page.getByTestId('columns-picker').click();
    await page.getByTestId('column-toggle-positions.platform').uncheck();
    await page.getByTestId('column-toggle-operations.fee').uncheck();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('crypto-positions').getByRole('columnheader', { name: 'Piattaforma' })).toHaveCount(0);
    await expect(page.getByTestId('crypto-operations-table').getByRole('columnheader', { name: 'Commissione' })).toHaveCount(0);
    await expect(page.getByTestId('crypto-operations-table').getByRole('columnheader', { name: 'Piattaforma' })).toBeVisible();
    await page.getByTestId('columns-picker').click();
    await page.getByTestId('columns-reset').click();
    await page.keyboard.press('Escape');
  });

  test('Recap: colonne Crypto e Crypto %, con i profitti delle posizioni aperte', async () => {
    await call('saveCryptoPrices', [{ symbol: 'ETH', price: 3000, priceDate: '2026-11-12' }]);
    const recap = await call<{ year: number; totalCrypto: number; cryptoPct: number; totalProfit: number; totalWealth: number; totalSaving: number; totalInvestment: number }[]>('getRecap');
    const y2026 = recap.find((r) => r.year === 2026)!;
    // investito netto del 2026 = acquisti − vendite delle operazioni dell'anno (può essere negativo se si è venduto di più)
    const ops = (await call<{ operations: { date: string; operation: string; total: number }[] }>('getCryptoOverview')).operations.filter((o) => o.date.startsWith('2026'));
    const net = ops.reduce((a, o) => a + (o.operation === 'SELL' ? -o.total : o.total), 0);
    expect(y2026.totalCrypto).toBeCloseTo(net, 2);
    expect(ops.some((o) => o.operation === 'BUY')).toBe(true);
    expect(y2026.totalWealth).toBeCloseTo(y2026.totalSaving + y2026.totalInvestment + y2026.totalCrypto + y2026.totalProfit, 2);
    await nav('Recap');
    await expect(page.getByRole('columnheader', { name: 'Crypto', exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Crypto %' })).toBeVisible();
    await expect(page.getByRole('row', { name: /2026/ })).toBeVisible();
  });

  test('Patrimonio: il campo Crypto si precompila col valore attuale delle crypto', async () => {
    const overview = await call<{ recap: { value: number } }>('getCryptoOverview');
    expect(overview.recap.value).toBeGreaterThan(0);
    await nav('Home');
    await nav('Patrimonio');
    const expected = overview.recap.value.toFixed(2);
    await expect(page.getByLabel('Crypto', { exact: true })).toHaveValue(expected);
    await expect(page.getByTestId('wealth-crypto-hint')).toBeVisible();
    await page.getByLabel('Crypto', { exact: true }).fill('1');
    await page.getByTestId('wealth-crypto-fill').click();
    await expect(page.getByLabel('Crypto', { exact: true })).toHaveValue(expected);
  });
});

test.describe('novità 0.10.0: tipologie dei conti, grafici Risparmi, Analisi, schede Impostazioni (F37-F40)', () => {
  test.describe.configure({ mode: 'serial' });
  type Lk2 = { accounts: { id: number; name: string }[]; categories: { id: number; groupType: string }[] };
  let soloEntrate = 0;
  let soloSpese = 0;

  test('Impostazioni: quattro schede (Info, Backup automatico, Esporta/Importa CSV, Database MySQL)', async () => {
    await nav('Impostazioni');
    const tabs = page.getByRole('tablist');
    await expect(tabs.getByRole('tab')).toHaveText(['Info', 'Backup automatico', 'Esporta/Importa database (CSV)', 'Database']);
    await expect(page.getByTestId('settings-tab-info')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('app-info')).toBeVisible();
    for (const id of ['backup-card', 'db-export', 'db-import']) await expect(page.getByTestId(id)).toBeHidden();

    await page.getByTestId('settings-tab-backup').click();
    await expect(page.getByTestId('backup-card')).toBeVisible();
    await expect(page.getByTestId('app-info')).toBeHidden();
    await page.getByTestId('settings-tab-csv').click();
    await expect(page.getByTestId('db-export')).toBeVisible();
    await expect(page.getByTestId('db-import')).toBeVisible();
    await expect(page.getByTestId('backup-card')).toBeHidden();
    await page.getByTestId('settings-tab-database').click();
    await expect(page.getByTestId('database-panel')).toBeVisible();
    await expect(page.getByTestId('db-export')).toBeHidden();

    // frecce da tastiera
    await page.getByTestId('settings-tab-database').focus();
    await page.keyboard.press('ArrowRight'); // dall'ultima si torna alla prima
    await expect(page.getByTestId('settings-tab-info')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('settings-tab-database')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('settings-tab-info').click();
    await expect(page.getByTestId('app-info')).toBeVisible();
  });

  test('Conti: la tipologia si sceglie nel form (menu a tre stati) e si vede nella colonna Tipologie', async () => {
    await nav('Conti');
    await page.getByTestId('new-account').click();
    const form = page.getByTestId('entity-form');
    for (const t of ['useForIncome', 'useForExpense', 'useForSaving', 'useForInvestment']) await expect(form.getByTestId(`account-type-${t}`)).toHaveValue('used'); // nuovo conto: usato per tutto
    await form.getByLabel('Nome').fill('Solo Entrate 100');
    await form.getByTestId('account-type-useForExpense').selectOption('unused');
    await form.getByTestId('account-type-useForSaving').selectOption('unused');
    await form.getByTestId('account-type-useForInvestment').selectOption('unused');
    await form.getByTestId('account-type-useForIncome').selectOption('default');
    await form.getByRole('button', { name: 'Salva' }).click();
    await expect(form).toHaveCount(0);
    const row = page.getByTestId('manager-account').getByRole('row', { name: /Solo Entrate 100/ });
    await expect(row.locator('[data-testid^="types-"]')).toHaveText('Entrate');
    await expect(page.getByTestId('manager-account').getByRole('columnheader', { name: 'Tipologie' })).toBeVisible();

    const l = await call<Lk2>('getLookups');
    soloEntrate = l.accounts.find((a) => a.name === 'Solo Entrate 100')!.id;
    soloSpese = (await call<{ id: number }>('createEntity', 'account', { name: 'Solo Spese 100', currency: 'EUR', start_amount: 0, useForIncome: false, useForSaving: false, useForInvestment: false, isDefaultExpense: true })).id;
    // un conto esistente (creato prima delle tipologie) risulta usato per tutte
    await nav('Home');
    await nav('Conti');
    await expect(page.getByTestId('manager-account').locator('[data-testid^="types-"]').first()).toHaveText('Tutte');
    await expect(page.getByTestId('manager-account').getByRole('row', { name: /Solo Spese 100/ }).locator('[data-testid^="types-"]')).toHaveText('Spese');
  });

  test('«Nuova voce» mostra solo i conti della tipologia, con il predefinito preselezionato; in modifica il conto già scelto resta', async () => {
    const options = async (form: ReturnType<Page['getByTestId']>) => (await form.getByLabel('Conto').locator('option').allTextContents()).map((t) => t.replace(/\s*\([A-Z]{3}\)\s*$/, '').trim());
    await nav('Entrate');
    await page.getByTestId('new-income').click();
    let form = page.getByTestId('entity-form');
    let names = await options(form);
    expect(names).toContain('Solo Entrate 100');
    expect(names).not.toContain('Solo Spese 100');
    await expect(form.getByLabel('Conto')).toHaveValue(String(soloEntrate)); // predefinito per le entrate
    await page.getByRole('button', { name: 'Annulla' }).click();

    await nav('Spese');
    await page.getByTestId('new-expense').click();
    form = page.getByTestId('entity-form');
    names = await options(form);
    expect(names).toContain('Solo Spese 100');
    expect(names).not.toContain('Solo Entrate 100');
    await expect(form.getByLabel('Conto')).toHaveValue(String(soloSpese));
    await page.getByRole('button', { name: 'Annulla' }).click();

    for (const [label, id] of [['Risparmi', 'new-saving'], ['Investimenti', 'new-investment']] as const) {
      await nav(label);
      await page.getByTestId(id).click();
      names = await options(page.getByTestId('entity-form'));
      expect(names).not.toContain('Solo Entrate 100');
      expect(names).not.toContain('Solo Spese 100');
      await page.getByRole('button', { name: 'Annulla' }).click();
    }

    // una spesa già registrata su un conto non abilitato alle spese si può ancora modificare senza perdere il conto
    const l = await call<Lk2>('getLookups');
    const cat = l.categories.find((c) => c.groupType === 'EXPENSE' || c.groupType === 'ANY')!.id;
    await call('createEntity', 'expense', { date: today, name: 'Spesa su conto entrate 100', categoryID: cat, accountID: soloEntrate, amount: 1, currency: 'EUR' });
    await nav('Home');
    await nav('Spese');
    await page.getByTestId('search-input').fill('Spesa su conto entrate 100');
    await page.getByTestId('manager-expense').getByTitle('Modifica', { exact: true }).first().click();
    const edit = page.getByTestId('entity-form');
    expect(await options(edit)).toContain('Solo Entrate 100');
    await expect(edit.getByLabel('Conto')).toHaveValue(String(soloEntrate));
    await page.getByRole('button', { name: 'Annulla' }).click();
  });

  test('Conti: con nessun conto abilitato per la tipologia il form lo segnala', async () => {
    const l = await call<Lk2>('getLookups');
    for (const a of l.accounts) await call('updateEntity', 'account', a.id, { useForInvestment: false, isDefaultInvestment: false });
    await nav('Home');
    await nav('Investimenti');
    await page.getByTestId('new-investment').click();
    await expect(page.getByTestId('no-typed-account')).toContainText('Nessun conto è usato per gli investimenti');
    await page.getByRole('button', { name: 'Annulla' }).click();
    for (const a of l.accounts) await call('updateEntity', 'account', a.id, { useForInvestment: true });
  });

  test('Risparmi: barre per anno (anno e cumulato) e torta per nome / per conto', async () => {
    const l = await call<Lk2>('getLookups');
    const cat = l.categories.find((c) => c.groupType === 'SAVING')!.id;
    const mk = (date: string, name: string, accountID: number, currentAmount: number) =>
      call('createEntity', 'saving', { date, name, categoryID: cat, accountID, currentAmount, currency: 'EUR' });
    await mk('2024-05-01', 'Fondo grafici A', l.accounts[0].id, 100);
    await mk('2026-05-01', 'fondo GRAFICI a', l.accounts[1].id, 50);
    await mk('2026-06-01', 'Fondo grafici B', l.accounts[0].id, 70);

    await nav('Home');
    await nav('Risparmi');
    await expect(page.getByTestId('saving-chart-bars').locator('canvas')).toBeVisible();
    await expect(page.getByTestId('saving-chart-pie').locator('canvas')).toBeVisible();
    expect(JSON.parse((await page.getByTestId('saving-chart-bars').getAttribute('data-colors')) ?? '[]')).toEqual(['#3b82f6', '#10b981']);

    const savings = await call<{ name: string; accountID: number; currentAmount: number }[]>('listEntities', 'saving');
    const pieCount = async () => (JSON.parse((await page.getByTestId('saving-chart-pie').getAttribute('data-colors')) ?? '[]') as string[]).length;
    const positive = (key: (s: { name: string; accountID: number }) => string) => {
      const sums = new Map<string, number>();
      for (const sv of savings) sums.set(key(sv), (sums.get(key(sv)) ?? 0) + Number(sv.currentAmount));
      return [...sums.values()].filter((v) => v > 0).length;
    };
    await expect(page.getByTestId('saving-chart-pie-card')).toContainText('Distribuzione per nome');
    await expect.poll(pieCount).toBe(positive((sv) => sv.name.trim().toLowerCase()));
    await page.getByTestId('saving-pie-account').click();
    await expect(page.getByTestId('saving-chart-pie-card')).toContainText('Distribuzione per conto');
    await expect.poll(pieCount).toBe(positive((sv) => String(sv.accountID)));

    // la torta segue la ricerca, le barre per anno no
    await page.getByTestId('search-input').fill('zzz-nessun-risultato');
    await expect(page.getByTestId('saving-chart-pie-empty')).toBeVisible();
    await expect(page.getByTestId('saving-chart-bars-empty')).toHaveCount(0);
    await expect(page.getByTestId('saving-chart-bars').locator('canvas')).toBeVisible();
    await page.getByTestId('search-input').fill('');
  });

  test('Analisi: voce di menu dopo Anagrafiche; esecuzione, NULL, ordinamento, errori e sola lettura', async () => {
    const labels = await page.getByTestId('nav').getByRole('button').allTextContents();
    const trimmed = labels.map((t) => t.replace('▾', '').trim());
    expect(trimmed.indexOf('Analisi')).toBe(trimmed.indexOf('Anagrafiche') + 1);
    expect(trimmed.indexOf('Impostazioni')).toBe(trimmed.indexOf('Analisi') + 1);

    await nav('Analisi');
    await expect(page.getByRole('heading', { name: 'Analisi', level: 2 })).toBeVisible();
    await expect(page.getByTestId('analysis-placeholder')).toBeVisible();
    for (const id of ['analysis-run', 'analysis-export', 'analysis-save', 'analysis-load']) await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByTestId('analysis-schema')).toContainText('Tabelle e colonne');
    await page.getByTestId('analysis-schema').locator('summary').click();
    await expect(page.getByTestId('analysis-schema')).toContainText('saved_query');

    const sql = page.getByTestId('analysis-sql');
    await sql.fill("SELECT 3 AS numero, 'b' AS testo, NULL AS vuoto UNION ALL SELECT 1, 'a', NULL UNION ALL SELECT 2, NULL, NULL");
    await sql.press('Control+Enter');
    const table = page.getByTestId('analysis-table');
    await expect(table.getByRole('columnheader')).toHaveText(['numero', 'testo', 'vuoto']);
    await expect(page.getByTestId('analysis-row')).toHaveCount(3);
    await expect(page.getByTestId('analysis-count')).toContainText('3 righe');
    await expect(table.locator('tbody tr').first().locator('td').nth(2)).toHaveText('NULL');
    const firstColumn = async () => table.locator('tbody tr td:first-child').allTextContents();
    expect(await firstColumn()).toEqual(['3', '1', '2']);
    await table.getByRole('columnheader', { name: 'numero' }).click();
    expect(await firstColumn()).toEqual(['1', '2', '3']);
    await table.getByRole('columnheader', { name: /numero/ }).click();
    expect(await firstColumn()).toEqual(['3', '2', '1']);
    await table.getByRole('columnheader', { name: /numero/ }).click(); // terzo clic: ordine originale
    expect(await firstColumn()).toEqual(['3', '1', '2']);

    // dati reali dell'app
    await sql.fill('SELECT name FROM account ORDER BY name');
    await page.getByTestId('analysis-run').click();
    await expect(page.getByTestId('analysis-table')).toContainText('Solo Entrate 100');

    // nessuna riga
    await sql.fill("SELECT name FROM account WHERE name = 'non esiste'");
    await page.getByTestId('analysis-run').click();
    await expect(page.getByTestId('analysis-empty')).toBeVisible();

    // errori e sola lettura
    for (const [text, message] of [
      ['SELECT * FROM tabella_inesistente', 'Errore SQL'],
      ['DELETE FROM account', 'SELECT o WITH'],
      ['SELECT 1; SELECT 2', 'una sola query'],
      ['', 'Scrivi una query'],
    ] as const) {
      await sql.fill(text);
      await page.getByTestId('analysis-run').click();
      await expect(page.getByTestId('analysis-error')).toContainText(message);
    }
    const accounts = await call<unknown[]>('listEntities', 'account');
    expect(accounts.length).toBeGreaterThan(0); // nulla è stato cancellato
  });

  test('Analisi: Esporta CSV dei risultati e Salva / Carica / Sostituisci / Elimina query', async () => {
    await nav('Home');
    await nav('Analisi');
    const sql = page.getByTestId('analysis-sql');

    const out = join(tmpDir, 'analisi.csv');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, out);
    await sql.fill("SELECT 1 AS a, 'x,y' AS b UNION ALL SELECT 2, 'z'");
    await page.getByTestId('analysis-export').click();
    await expect(page.getByTestId('analysis-info')).toContainText('CSV salvato: 2 righe');
    expect(readFileSync(out, 'utf8').replace(/^\uFEFF/, '').trim().split('\r\n')).toEqual(['a,b', '1,"x,y"', '2,z']);
    await sql.fill('DELETE FROM account');
    await page.getByTestId('analysis-export').click();
    await expect(page.getByTestId('analysis-error')).toContainText('SELECT o WITH');

    // salva
    await sql.fill('SELECT 11 AS undici');
    await page.getByTestId('analysis-save').click();
    await page.getByTestId('analysis-save-name').fill('  ');
    await page.getByTestId('analysis-save-confirm').click();
    await expect(page.getByTestId('analysis-dialog-error')).toContainText('nome');
    await page.getByTestId('analysis-save-name').fill('Undici');
    await page.getByTestId('analysis-save-confirm').click();
    await expect(page.getByTestId('analysis-info')).toContainText('Query «Undici» salvata');
    await expect(page.getByTestId('analysis-loaded')).toContainText('Undici');

    await sql.fill('SELECT 22 AS ventidue');
    await page.getByTestId('analysis-save').click();
    await expect(page.getByTestId('analysis-save-name')).toHaveValue('Undici'); // propone il nome della query caricata
    await page.getByTestId('analysis-save-name').fill('Ventidue');
    await page.getByTestId('analysis-save-confirm').click();

    // carica
    await sql.fill('SELECT 0');
    await page.getByTestId('analysis-load').click();
    const dialog = page.getByTestId('analysis-load-dialog');
    await expect(dialog.locator('li')).toHaveText([/Undici/, /Ventidue/]);
    await dialog.locator('li', { hasText: 'Undici' }).getByRole('button').first().click();
    await expect(sql).toHaveValue('SELECT 11 AS undici');
    await expect(page.getByTestId('analysis-loaded')).toContainText('Undici');
    await page.getByTestId('analysis-run').click();
    await expect(page.getByTestId('analysis-table')).toContainText('undici');

    // stesso nome (anche con maiuscole diverse) = sostituisce
    await sql.fill('SELECT 111 AS centoundici');
    await page.getByTestId('analysis-save').click();
    await page.getByTestId('analysis-save-name').fill('UNDICI');
    await page.getByTestId('analysis-save-confirm').click();
    await page.getByTestId('analysis-load').click();
    await expect(page.getByTestId('analysis-load-dialog').locator('li')).toHaveCount(2);
    await page.getByTestId('analysis-load-close').click();

    // le query salvate restano dopo aver cambiato pagina; elimina
    await nav('Home');
    await nav('Analisi');
    await page.getByTestId('analysis-load').click();
    await expect(page.getByTestId('analysis-load-dialog')).toContainText('UNDICI');
    const first = page.getByTestId('analysis-load-dialog').locator('li', { hasText: 'UNDICI' });
    await first.getByTitle('Elimina').click(); // la conferma è accettata dal gestore dei dialog
    await expect(page.getByTestId('analysis-load-dialog').locator('li')).toHaveCount(1);
    await expect(page.getByTestId('analysis-load-dialog')).not.toContainText('UNDICI');
    await page.getByTestId('analysis-load-dialog').locator('li').getByTitle('Elimina').click();
    await expect(page.getByTestId('analysis-load-empty')).toBeVisible();
    await page.getByTestId('analysis-load-close').click();
  });
});

test.describe('novità 0.11.0: Anagrafiche (valute, app_settings), colonne di default, grafici Investimenti, ricerca Conti, Recap (F41-F45)', () => {
  test.describe.configure({ mode: 'serial' });

  test('Anagrafiche: ordine Gruppi di categorie, Categorie, currency, Pagatori, app_settings', async () => {
    await nav('Anagrafiche');
    const ids = await page.locator('[data-testid^="manager-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(ids).toEqual(['manager-categorygroup', 'manager-category', 'manager-currency', 'manager-payer', 'manager-app_settings']);
  });

  test('Valute: crea, valida, modifica, compare nei menu e si elimina solo se non usata', async () => {
    await nav('Anagrafiche');
    const section = page.getByTestId('manager-currency');
    await expect(section.locator('[data-code="EUR"]')).toBeVisible();
    await expect(section.getByTestId('currency-use-EUR')).not.toHaveText('0'); // usata dai conti

    await page.getByTestId('new-currency').click();
    const form = page.getByTestId('currency-form');
    await page.getByTestId('currency-code').fill('jp');
    await page.getByTestId('currency-name').fill('Yen giapponese');
    await page.getByTestId('currency-save').click();
    await expect(page.getByTestId('currency-form-error')).toContainText('3 lettere');
    await page.getByTestId('currency-code').fill('jpy');
    await expect(page.getByTestId('currency-code')).toHaveValue('JPY');
    await page.getByTestId('currency-symbol').fill('¥');
    await page.getByTestId('currency-save').click();
    await expect(form).toHaveCount(0);
    await expect(section.locator('[data-code="JPY"]')).toContainText('Yen giapponese');
    await expect(section.getByTestId('currency-use-JPY')).toHaveText('0');

    // codice già presente
    await page.getByTestId('new-currency').click();
    await page.getByTestId('currency-code').fill('EUR');
    await page.getByTestId('currency-name').fill('Doppione');
    await page.getByTestId('currency-save').click();
    await expect(page.getByTestId('currency-form-error')).toContainText('esiste già');
    await page.getByRole('button', { name: 'Annulla' }).click();

    // modifica: il codice non si cambia
    await section.getByTestId('currency-edit-JPY').click();
    await expect(page.getByTestId('currency-code')).toBeDisabled();
    await page.getByTestId('currency-name').fill('Yen');
    await page.getByTestId('currency-save').click();
    await expect(section.locator('[data-code="JPY"]')).toContainText('Yen');
    await expect(section.locator('[data-code="JPY"]')).not.toContainText('giapponese');

    // la nuova valuta compare nel form del conto
    await nav('Conti');
    await page.getByTestId('new-account').click();
    expect(await page.getByTestId('entity-form').getByLabel('Valuta').locator('option').allTextContents()).toEqual(expect.arrayContaining([expect.stringContaining('JPY')]));
    await page.getByRole('button', { name: 'Annulla' }).click();

    // eliminazione: EUR è in uso (rifiutata), JPY no
    await nav('Anagrafiche');
    await section.getByTestId('currency-delete-EUR').click(); // la conferma è accettata dal gestore dei dialog
    await expect(page.getByTestId('currency-error')).toContainText('EUR è usata da');
    await expect(section.locator('[data-code="EUR"]')).toBeVisible();
    await section.getByTestId('currency-delete-JPY').click();
    await expect(section.locator('[data-code="JPY"]')).toHaveCount(0);
    await expect(page.getByTestId('currency-error')).toHaveCount(0);
  });

  test('app_settings: colonne nascoste di default per sezione, modificabili con le caselle; valgono per chi non ha scelto', async () => {
    await nav('Anagrafiche');
    const section = page.getByTestId('manager-app_settings');
    for (const s of ['expense', 'income', 'saving', 'investment', 'etf', 'crypto', 'account']) await expect(section.locator(`[data-key="columns.default:${s}"]`)).toBeVisible();
    await expect(section.getByTestId('setting-value-columns.default:income')).toHaveText('Nascoste: Note, Tag');
    await expect(section.getByTestId('setting-value-columns.default:expense')).toHaveText('Nessuna colonna nascosta');

    // Entrate: Note e Tag nascoste (predefinito del database)
    await nav('Entrate');
    const incomes = page.getByTestId('manager-income');
    await expect(incomes.getByRole('columnheader', { name: 'Note', exact: true })).toHaveCount(0);
    await expect(incomes.getByRole('columnheader', { name: 'Tag', exact: true })).toHaveCount(0);

    // cambio il predefinito: ora solo Note nascosta
    await nav('Anagrafiche');
    await section.getByTestId('setting-edit-columns.default:income').click();
    const form = page.getByTestId('setting-form');
    await expect(form.getByTestId('setting-hide-notes')).toBeChecked();
    await expect(form.getByTestId('setting-hide-tags')).toBeChecked();
    await expect(form.getByTestId('setting-hide-name')).toHaveCount(0); // colonne che identificano la riga: non nascondibili
    await form.getByTestId('setting-hide-tags').uncheck();
    await form.getByTestId('setting-save').click();
    await expect(form).toHaveCount(0);
    await expect(section.getByTestId('setting-value-columns.default:income')).toHaveText('Nascoste: Note');

    await nav('Entrate');
    await expect(incomes.getByRole('columnheader', { name: 'Tag', exact: true })).toBeVisible();
    await expect(incomes.getByRole('columnheader', { name: 'Note', exact: true })).toHaveCount(0);
    // «Ripristina predefinite» riporta ai predefiniti del database
    await page.getByTestId('columns-picker').click();
    await page.getByTestId('column-toggle-notes').check();
    await expect(incomes.getByRole('columnheader', { name: 'Note', exact: true })).toBeVisible();
    await page.getByTestId('columns-reset').click();
    await expect(incomes.getByRole('columnheader', { name: 'Note', exact: true })).toHaveCount(0);
    await expect(incomes.getByRole('columnheader', { name: 'Tag', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    // ripristino il predefinito originale; una riga qualsiasi: valore errato rifiutato, eliminazione
    await nav('Anagrafiche');
    await section.getByTestId('setting-edit-columns.default:income').click();
    await page.getByTestId('setting-hide-tags').check();
    await page.getByTestId('setting-save').click();
    await expect(section.getByTestId('setting-value-columns.default:income')).toHaveText('Nascoste: Note, Tag');
    await section.getByTestId('setting-edit-columns.default:crypto').click();
    await page.getByTestId('setting-hide-positions.platform').check();
    await page.getByTestId('setting-save').click();
    await expect(section.getByTestId('setting-value-columns.default:crypto')).toContainText('Posizioni: Piattaforma');
    await section.getByTestId('setting-delete-columns.default:crypto').click();
    await expect(section.locator('[data-key="columns.default:crypto"]')).toHaveCount(0);
    await expect(section.locator('[data-key="columns.default:account"]')).toBeVisible();
  });

  test('Conti: barra di ricerca (nome, banca, IBAN…) e menu Colonne', async () => {
    await call('createEntity', 'account', { name: 'Conto ricercabile 110', currency: 'EUR', start_amount: 0, bank: 'Banca Zeta', iban: 'IT99Z1234500000000009999', BIC_SWIFT: 'ZETAITMM' });
    await nav('Home');
    await nav('Conti');
    const table = page.getByTestId('manager-account');
    const total = await table.locator('tbody tr:not(:has(td.empty))').count();
    expect(total).toBeGreaterThan(2);
    await expect(page.getByTestId('accounts-toolbar').getByTestId('search-input')).toBeVisible();

    for (const [text, expected] of [['ricercabile 110', 'Conto ricercabile 110'], ['banca zeta', 'Conto ricercabile 110'], ['IT99Z12345', 'Conto ricercabile 110'], ['zetaitmm', 'Conto ricercabile 110']] as const) {
      await page.getByTestId('search-input').fill(text);
      await expect(table.locator('tbody tr:not(:has(td.empty))'), text).toHaveCount(1);
      await expect(table.locator('tbody tr:not(:has(td.empty))')).toContainText(expected);
    }
    await expect(page.getByTestId('search-count')).toContainText('1 risultato');
    await page.getByTestId('search-input').fill('zzz-nessun-risultato');
    await expect(table.locator('tbody tr:not(:has(td.empty))')).toHaveCount(0);
    await expect(page.getByTestId('search-count')).toContainText('Nessun risultato');
    await page.getByTestId('search-clear').click();
    await expect(table.locator('tbody tr:not(:has(td.empty))')).toHaveCount(total);

    // menu Colonne
    await page.getByTestId('columns-picker').click();
    await expect(page.getByTestId('column-toggle-name')).toHaveCount(0);
    await expect(page.getByTestId('column-toggle-types')).toBeChecked();
    await page.getByTestId('column-toggle-currentAmount').uncheck();
    await page.getByTestId('column-toggle-types').uncheck();
    await page.keyboard.press('Escape');
    await expect(table.getByRole('columnheader', { name: 'Saldo attuale' })).toHaveCount(0);
    await expect(table.getByRole('columnheader', { name: 'Tipologie' })).toHaveCount(0);
    await expect(table.getByRole('columnheader', { name: 'Banca' })).toBeVisible();
    await expect(page.getByTestId('columns-picker')).toContainText('2 nascoste');
    await nav('Home');
    await nav('Conti'); // la scelta resta
    await expect(table.getByRole('columnheader', { name: 'Saldo attuale' })).toHaveCount(0);
    await page.getByTestId('columns-picker').click();
    await page.getByTestId('columns-reset').click();
    await page.keyboard.press('Escape');
    await expect(table.getByRole('columnheader', { name: 'Saldo attuale' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Tipologie' })).toBeVisible();
  });

  test('Investimenti: barre per anno (investito e cumulato) e torta per nome / per conto', async () => {
    const l = await call<{ accounts: { id: number }[]; categories: { id: number; groupType: string }[] }>('getLookups');
    const cat = l.categories.find((c) => c.groupType === 'INVESTMENT')!.id;
    const mk = (startDate: string, name: string, accountID: number, investedAmount: number) =>
      call('createEntity', 'investment', { startDate, name, categoryID: cat, accountID, investedAmount, currentValue: investedAmount * 2, currency: 'EUR' });
    await mk('2023-05-01', 'Fondo inv grafici A', l.accounts[0].id, 400);
    await mk('2026-05-01', 'fondo INV grafici a', l.accounts[1].id, 100);
    await mk('2026-06-01', 'Fondo inv grafici B', l.accounts[0].id, 250);

    await nav('Home');
    await nav('Investimenti');
    await expect(page.getByTestId('investment-chart-bars').locator('canvas')).toBeVisible();
    await expect(page.getByTestId('investment-chart-pie').locator('canvas')).toBeVisible();
    expect(JSON.parse((await page.getByTestId('investment-chart-bars').getAttribute('data-colors')) ?? '[]')).toEqual(['#3b82f6', '#10b981']);

    const rows = await call<{ name: string; accountID: number; investedAmount: number }[]>('listEntities', 'investment');
    const pieCount = async () => (JSON.parse((await page.getByTestId('investment-chart-pie').getAttribute('data-colors')) ?? '[]') as string[]).length;
    const positive = (key: (r: { name: string; accountID: number }) => string) => {
      const sums = new Map<string, number>();
      for (const r of rows) sums.set(key(r), (sums.get(key(r)) ?? 0) + Number(r.investedAmount));
      return [...sums.values()].filter((v) => v > 0).length;
    };
    await expect(page.getByTestId('investment-chart-pie-card')).toContainText('Distribuzione per nome');
    await expect.poll(pieCount).toBe(positive((r) => r.name.trim().toLowerCase()));
    await page.getByTestId('investment-pie-account').click();
    await expect(page.getByTestId('investment-chart-pie-card')).toContainText('Distribuzione per conto');
    await expect.poll(pieCount).toBe(positive((r) => String(r.accountID)));

    await page.getByTestId('search-input').fill('zzz-nessun-risultato');
    await expect(page.getByTestId('investment-chart-pie-empty')).toBeVisible();
    await expect(page.getByTestId('investment-chart-bars').locator('canvas')).toBeVisible(); // le barre per anno ignorano filtro e ricerca
    await page.getByTestId('search-input').fill('');
    // i grafici di Risparmi restano al loro posto
    await nav('Risparmi');
    await expect(page.getByTestId('saving-charts')).toBeVisible();
    await expect(page.getByTestId('investment-charts')).toHaveCount(0);
  });

  test('Recap: righe dall\'anno più recente; il terzo clic su un titolo torna a questo ordine', async () => {
    await nav('Recap');
    const years = async () => (await page.locator('table tbody tr td:first-child').allTextContents()).map((t) => Number(t.trim())).filter(Boolean);
    await expect.poll(async () => (await years()).length).toBeGreaterThan(1); // attende il caricamento della tabella
    const first = await years();
    expect(first).toEqual([...first].sort((a, b) => b - a));
    const header = page.getByRole('columnheader', { name: /^Anno/ });
    await header.click();
    expect(await years()).toEqual([...first].sort((a, b) => a - b));
    await page.getByRole('columnheader', { name: /^Anno/ }).click();
    expect(await years()).toEqual([...first].sort((a, b) => b - a));
    await page.getByRole('columnheader', { name: /^Anno/ }).click(); // ordine originale = anno decrescente
    expect(await years()).toEqual(first);
  });

  test('transaction e transactionentry non esistono più nel database', async () => {
    await nav('Analisi');
    await page.getByTestId('analysis-sql').fill("SELECT name FROM sqlite_master WHERE name LIKE 'transaction%'");
    await page.getByTestId('analysis-run').click();
    await expect(page.getByTestId('analysis-empty')).toBeVisible();
    await page.getByTestId('analysis-sql').fill("SELECT key FROM app_settings WHERE key LIKE 'columns.default:%' ORDER BY key");
    await page.getByTestId('analysis-run').click();
    await expect(page.getByTestId('analysis-row').first()).toBeVisible();
    await page.getByTestId('analysis-sql').fill("SELECT name FROM sqlite_master WHERE name = 'currency'");
    await page.getByTestId('analysis-run').click();
    await expect(page.getByTestId('analysis-table')).toContainText('currency');
  });
});

test.describe('novità 0.12.0: scheda Database, filtro Anno, MySQL rimosso (F46-F48)', () => {
  test.describe.configure({ mode: 'serial' });

  test('Database: elenco di tutte le tabelle con il numero di elementi (annullando il Reset non cambia nulla)', async () => {
    await nav('Impostazioni');
    await page.getByTestId('settings-tab-database').click();
    const overview = await call<{ table: string; rows: number }[]>('getDatabaseOverview');
    expect(overview.map((t) => t.table)).toEqual(expect.arrayContaining(['account', 'expense', 'user', 'app_settings', 'crypto', 'schema_migrations']));
    expect(overview.some((t) => /^transaction/.test(t.table))).toBe(false);
    const panel = page.getByTestId('database-panel');
    await expect(panel.getByTestId('db-table-row')).toHaveCount(overview.length);
    for (const t of overview.filter((x) => ['account', 'expense', 'user', 'category'].includes(x.table))) {
      await expect(panel.getByTestId(`db-rows-${t.table}`), t.table).toHaveText(t.rows.toLocaleString('it-IT'));
    }
    await expect(panel.getByTestId('db-total')).toHaveText(overview.reduce((a, t) => a + t.rows, 0).toLocaleString('it-IT'));
    const names = await panel.getByTestId('db-table-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-table')));
    expect(names).toEqual([...(names as string[])].sort());

    // il Reset chiede conferma: senza la parola il pulsante resta spento; annullando non succede nulla
    await panel.getByTestId('db-reset').click();
    await expect(page.getByTestId('db-reset-run')).toBeDisabled();
    await page.getByTestId('db-reset-confirm').fill('reset');
    await expect(page.getByTestId('db-reset-run')).toBeDisabled();
    await page.getByTestId('db-reset-confirm').fill('RESET');
    await expect(page.getByTestId('db-reset-run')).toBeEnabled();
    await page.getByTestId('db-reset-cancel').click();
    await expect(page.getByTestId('db-reset-dialog')).toHaveCount(0);
    expect((await call<{ table: string; rows: number }[]>('getDatabaseOverview')).find((t) => t.table === 'user')!.rows).toBe(overview.find((t) => t.table === 'user')!.rows);
    await page.getByTestId('settings-tab-info').click();
  });

  test('filtro Anno: dal primo anno con una voce fino a un anno nel futuro', async () => {
    await call('createEntity', 'expense', { date: '2018-03-01', name: 'Voce antica 120', categoryID: (await call<{ categories: { id: number; groupType: string }[] }>('getLookups')).categories.find((c) => c.groupType === 'EXPENSE' || c.groupType === 'ANY')!.id, accountID: (await call<{ accounts: { id: number }[] }>('getLookups')).accounts[0].id, amount: 1, currency: 'EUR' });
    const first = await call<number>('getFirstEntryYear');
    expect(first).toBeLessThanOrEqual(2018);
    const current = new Date().getFullYear();
    for (const label of ['Spese', 'Entrate', 'Risparmi', 'Investimenti']) {
      await nav(label);
      await expect(page.getByLabel('Anno').first().locator('option').first()).toHaveText(String(Math.min(first, current))); // attende la risposta
      const years = (await page.getByLabel('Anno').first().locator('option').allTextContents()).map(Number);
      expect(years[0], label).toBe(Math.min(first, current));
      expect(years.at(-1), label).toBe(current + 1);
      expect(years, label).toEqual(Array.from({ length: current + 1 - years[0] + 1 }, (_, i) => years[0] + i)); // senza buchi
    }
  });
});

test.describe('Reset del database in un\'istanza a parte (F46)', () => {
  test.describe.configure({ mode: 'serial' });
  let dir: string;
  let inst: ElectronApplication;
  let win: Page;

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'mybudgets-reset-'));
    ({ instance: inst, win } = await launchApp(dir));
    await register(win, { username: 'admin', fullname: 'Amministratore', email: 'admin@e.it', password: 'Segreta123' });
    await expect(win.getByTestId('current-user')).toContainText('admin');
  });
  test.afterAll(async () => { await inst.close(); });

  test('Reset: copia di sicurezza, database ricreato da zero e ripartenza dalla registrazione', async () => {
    const lk = await callOn<{ accounts: { id: number }[] }>(win, 'getLookups');
    expect(lk.accounts).toHaveLength(0);
    await callOn(win, 'createEntity', 'account', { name: 'Da cancellare', currency: 'EUR', start_amount: 5 });
    await win.getByTestId('nav').getByRole('button', { name: 'Impostazioni', exact: true }).click();
    await win.getByTestId('settings-tab-database').click();
    await expect(win.getByTestId('db-rows-account')).toHaveText('1');
    await expect(win.getByTestId('db-rows-user')).toHaveText('1');

    await win.getByTestId('db-reset').click();
    await win.getByTestId('db-reset-confirm').fill('RESET');
    await win.getByTestId('db-reset-run').click();

    // nessun utente: si torna alla registrazione
    await expect(win.getByTestId('auth-page')).toBeVisible();
    await expect(win.getByTestId('register-username')).toBeVisible();
    // copia di sicurezza accanto al database, con i dati di prima
    const backups = readdirSync(dir).filter((n) => n.startsWith('mybudgets-prima-del-reset-') && n.endsWith('.sqlite'));
    expect(backups).toHaveLength(1);

    // un nuovo utente: database pulito (solo i dati di default), nessuna traccia del conto di prima
    await register(win, { username: 'nuovo', fullname: 'Nuovo', email: 'nuovo@e.it', password: 'Segreta123' });
    await expect(win.getByTestId('current-user')).toContainText('nuovo');
    const after = await callOn<{ accounts: { name: string }[]; categories: unknown[]; currencies: unknown[] }>(win, 'getLookups');
    expect(after.accounts).toHaveLength(0);
    expect(after.categories.length).toBeGreaterThan(0); // dati di default ricaricati
    expect(after.currencies.length).toBeGreaterThan(0);
    await win.getByTestId('nav').getByRole('button', { name: 'Impostazioni', exact: true }).click();
    await win.getByTestId('settings-tab-database').click();
    await expect(win.getByTestId('db-rows-user')).toHaveText('1');
    await expect(win.getByTestId('db-rows-account')).toHaveText('0');
    await expect(win.getByTestId('db-rows-expense')).toHaveText('0');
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

  const nav2 = (label: string) => navTo(page2, label);

  test('importo i CSV di gruppi e categorie: i gruppi sono classificati e i form mostrano le categorie giuste', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mybudgets-csv-'));
    copyFileSync(join(__dirname, '..', 'tests', 'fixtures', 'categorygroup.csv'), join(dir, 'categorygroup.csv'));
    copyFileSync(join(__dirname, '..', 'tests', 'fixtures', 'category.csv'), join(dir, 'category.csv'));
    await stubOpenDialog(app2, [dir]);

    await nav2('Impostazioni');
    await page2.getByTestId('settings-tab-csv').click();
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
    await callOn(win, 'createEtfOperation', { data_operazione: today, operazione: 'ACQUISTO', titolo: 'ETF di Mario', isin: 'IE00B4L5Y983', prezzo: 100, quantita: 3, commissione: 1 });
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
    // anche le operazioni ETF sono per utente
    expect((await callOn<{ operations: unknown[]; recap: { count: number } }>(win, 'getEtfOverview')).operations).toEqual([]);
    await navTo(win, 'ETF');
    await expect(win.getByTestId('etf-positions-empty')).toBeVisible();
    await expect(win.getByTestId('etf-recap-count')).toHaveText('0');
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
    await expect(win.getByTestId('settings-panel-info').getByTestId('app-info')).toBeVisible(); // la scheda Info è per tutti
    for (const tab of ['backup', 'csv', 'database']) { // le altre schede mostrano solo la nota riservata agli amministratori
      await win.getByTestId(`settings-tab-${tab}`).click();
      await expect(win.getByTestId(`settings-panel-${tab}`).getByTestId('admin-only-note')).toBeVisible();
    }
    for (const id of ['backup-card', 'db-export', 'db-import']) await expect(win.getByTestId(id)).toHaveCount(0);
    await win.getByTestId('nav').getByRole('button', { name: 'Anagrafiche', exact: true }).click(); // app_settings: solo amministratori; le valute no
    await expect(win.getByTestId('manager-app_settings').getByTestId('admin-only-note')).toBeVisible();
    await expect(win.getByTestId('setting-row')).toHaveCount(0);
    await expect(win.getByTestId('manager-currency')).toBeVisible();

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
    // schema della 0.6.0 (fino alla migrazione 4): l'app, avviandosi, applica la migrazione 5 (ETF per utente)
    await runMigrations(db, SQLITE_MIGRATIONS.filter((m) => m.version < 5));
    await db.execute("INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (3,'utente3','Utente locale','utente3@localhost','','admin')");
    await db.execute("INSERT INTO `categorygroup` (`id`,`name`,`type`) VALUES (1,'Storico','EXPENSE')");
    await db.execute("INSERT INTO `category` (`id`,`groupID`,`name`) VALUES (1,1,'Vecchia categoria')");
    await db.execute("INSERT INTO `account` (`id`,`userID`,`name`,`currency`) VALUES (1,3,'Conto storico','EUR')");
    await db.execute("INSERT INTO `expense` (`userID`,`categoryID`,`accountID`,`name`,`date`,`amount`,`currency`) VALUES (3,1,1,'Spesa storica',?,5,'EUR')", [today]);
    // operazioni ETF e prezzi della vecchia versione: senza proprietario, e con la tabella duplicata etf_prices
    await db.execute("INSERT INTO `etf` (`data_operazione`,`operazione`,`broker`,`titolo`,`isin`,`prezzo`,`quantita`,`sub_totale`,`commissione`,`totale`) VALUES ('2025-05-10','ACQUISTO','DEGIRO','ETF storico','IE00B4L5Y983',50,4,200,1,201)");
    await db.execute("INSERT INTO `etf_price` (`isin`,`price`,`price_date`,`symbol`) VALUES ('IE00B4L5Y983', 55, '2026-11-10', 'SWDA.MI')");
    await db.execute("INSERT INTO `etf_prices` (`isin`,`last_price`,`last_price_date`) VALUES ('IE00B4L5Y983', 54, '2026-11-01')");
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

  test('le operazioni ETF della vecchia versione passano all\'utente 3; etf_prices non esiste più', async () => {
    await navTo(win, 'ETF');
    await expect(win.getByTestId('etf-position-row')).toHaveCount(1);
    const row = win.getByTestId('etf-position-row');
    await expect(row).toContainText('ETF storico');
    await expect(row).toContainText('SWDA.MI'); // il ticker salvato in etf_price.symbol
    await expect(row.getByTestId('etf-position-quantity')).toHaveText('4');
    await expect(row.getByTestId('etf-position-invested')).toContainText('201,00');
    await expect(row.getByTestId('etf-position-price')).toContainText('55,00');
    await expect(win.getByTestId('etf-recap-count')).toHaveText('1');

    const copy = new BetterSqlite3(join(dir, 'legacy.sqlite'), { readonly: true });
    const columns = (copy.prepare("PRAGMA table_info('etf')").all() as { name: string }[]).map((c) => c.name);
    const tables = (copy.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
    expect(columns).toContain('userID');
    expect(tables).not.toContain('etf_prices');
    expect((copy.prepare('SELECT userID FROM etf').get() as { userID: number }).userID).toBe(3);
    copy.close();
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

  const gotoSettings = async () => {
    await win.getByTestId('nav').getByRole('button', { name: 'Impostazioni', exact: true }).click();
    await win.getByTestId('settings-tab-backup').click();
  };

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
