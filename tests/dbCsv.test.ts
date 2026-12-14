import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { runMigrations } from '../src/main/db/migrate';
import { IMPORT_TABLES, SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { assertCascadeSafe } from '../src/main/services/tableReplace';
import {
  exportDatabaseCsv, importDatabaseCsv, inspectDatabaseCsv, listDatabaseTables, parseTableCsv,
} from '../src/main/services/dbCsv';
import { parseCsv } from '../src/main/services/csv';
import { createFixture, insertExpense, insertIncome, type Fixture } from './helpers';

const spec = (name: string) => IMPORT_TABLES.find((t) => t.table === name)!;
const fixture = (name: string) => ({ name, content: readFileSync(join(__dirname, 'fixtures', name), 'utf8') });

async function emptyDb() {
  const db = SqliteDatabase.open(':memory:');
  await runMigrations(db, SQLITE_MIGRATIONS);
  return db;
}

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
});

describe('elenco ed esportazione del database in CSV (F18)', () => {
  it('elenca tutte le tabelle in ordine di dipendenza con il numero di righe', async () => {
    await insertExpense(f.db, f, { date: '2026-10-01', amount: 1, categoryID: f.catExtra });
    const list = await listDatabaseTables(f.db);
    expect(list.map((t) => t.table)).toEqual(IMPORT_TABLES.map((t) => t.table));
    expect(list).toHaveLength(17);
    expect(list.find((t) => t.table === 'user')!.rows).toBe(2);
    expect(list.find((t) => t.table === 'expense')!.rows).toBe(1);
    expect(list.find((t) => t.table === 'etf')!.rows).toBe(0);
  });

  it('esporta solo le tabelle scelte, in ordine di dipendenza, con intestazione e id', async () => {
    await insertExpense(f.db, f, { date: '2026-10-01', amount: 12.5, categoryID: f.catExtra, name: 'Caffè, "bar"' });
    const { files } = await exportDatabaseCsv(f.db, ['expense', 'account']);
    expect(files.map((x) => x.name)).toEqual(['account.csv', 'expense.csv']);
    const [header, line] = parseCsv(files[1].content);
    expect(header).toEqual(spec('expense').columns.map((c) => c.name));
    expect(files[1].rows).toBe(1);
    const get = (col: string) => line[header.indexOf(col)];
    expect(get('name')).toBe('Caffè, "bar"');
    expect(get('amount')).toBe('12.5');
    expect(get('id')).not.toBe('');
    expect(get('description')).toBe(''); // NULL -> campo vuoto
  });

  it('rifiuta selezioni vuote o tabelle sconosciute', async () => {
    await expect(exportDatabaseCsv(f.db, [])).rejects.toThrow(/almeno una tabella/);
    await expect(exportDatabaseCsv(f.db, ['user; DROP TABLE user'])).rejects.toThrow(/sconosciute/);
  });

  it('il gruppo di categorie esporta anche il tipo', async () => {
    const { files } = await exportDatabaseCsv(f.db, ['categorygroup']);
    const [header, line] = parseCsv(files[0].content);
    expect(header).toContain('type');
    expect(line[header.indexOf('type')]).toBe('ANY');
  });
});

describe('lettura e validazione dei CSV', () => {
  const t = spec('expense');
  const head = 'id,userID,categoryID,accountID,name,description,date,amount,currency,createdAt,modifiedAt,tags,isTaxDeductible';
  const row = '1,3,1,1,Spesa,,2026-10-01,12.50,EUR,2026-10-01 10:00:00,2026-10-01 10:00:00,,0';

  it('legge righe valide: numeri convertiti, campi vuoti = NULL', () => {
    const { rows, errors } = parseTableCsv(t, `${head}\r\n${row}\r\n`);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ id: 1, amount: 12.5, description: null, tags: null, date: '2026-10-01', isTaxDeductible: 0 });
  });

  it('accetta BOM e intestazioni con maiuscole diverse', () => {
    const { rows, errors } = parseTableCsv(t, `\uFEFF${head.replace('userID', 'USERID')}\n${row}`);
    expect(errors).toEqual([]);
    expect(rows[0].userID).toBe(3);
  });

  it('segnala colonne sconosciute, mancanti e ripetute', () => {
    expect(parseTableCsv(t, `${head},extra\n${row},x`).errors[0]).toMatch(/colonne non riconosciute: extra/);
    expect(parseTableCsv(t, head.replace(',amount', '') + '\n').errors[0]).toMatch(/colonne mancanti: amount/);
    expect(parseTableCsv(t, `${head},amount\n`).errors.join()).toMatch(/ripetute/);
  });

  it('segnala valori non validi con riga e colonna', () => {
    const bad = `${head}\n${row}\nX,3,1,1,Spesa,,2026-02-30,abc,EUR,2026-10-01,2026-10-01,,0`;
    const { errors } = parseTableCsv(t, bad);
    expect(errors.join('\n')).toMatch(/riga 3, colonna id: serve un numero intero/);
    expect(errors.join('\n')).toMatch(/riga 3, colonna date: data non valida/);
    expect(errors.join('\n')).toMatch(/riga 3, colonna amount: serve un numero/);
    expect(errors.join('\n')).not.toMatch(/riga 2/);
  });

  it('segnala righe con un numero di colonne sbagliato e file vuoti o con virgolette aperte', () => {
    expect(parseTableCsv(t, `${head}\n1,2,3`).errors[0]).toMatch(/riga 2: attese 13 colonne, trovate 3/);
    expect(parseTableCsv(t, '').errors[0]).toMatch(/vuoto/);
    expect(parseTableCsv(t, `${head}\n"aperta`).errors[0]).toMatch(/virgolette/);
  });

  it('limita il numero di errori riportati', () => {
    const many = [head, ...Array.from({ length: 50 }, () => 'x,3,1,1,S,,2026-10-01,1,EUR,,,,0')].join('\n');
    const { errors } = parseTableCsv(t, many);
    expect(errors.length).toBeLessThanOrEqual(21);
    expect(errors[errors.length - 1]).toMatch(/altri errori omessi/);
  });

  it('la colonna facoltativa type può mancare nei gruppi di categorie', () => {
    const { errors } = parseTableCsv(spec('categorygroup'), 'id,name,description,icon,color,createdAt,modifiedAt\n1,Income,,,,2026-01-01 00:00:00,2026-01-01 00:00:00');
    expect(errors).toEqual([]);
  });
});

describe('importazione dei CSV (F18)', () => {
  it('importa i CSV di gruppi e categorie esportati da MySQL (senza colonna type) e classifica i gruppi', async () => {
    const target = await emptyDb();
    const files = [fixture('categorygroup.csv'), fixture('category.csv')];
    const inspected = inspectDatabaseCsv(files);
    expect(inspected.tables.map((t) => [t.table, t.rows, t.errors])).toEqual([['categorygroup', 4, []], ['category', 42, []]]);

    const res = await importDatabaseCsv(target, files, ['categorygroup', 'category']);
    expect(res.tables).toEqual({ categorygroup: 4, category: 42 });
    const groups = await target.query<{ id: number; name: string; type: string }>('SELECT id, name, type FROM categorygroup ORDER BY id');
    expect(groups.map((g) => [g.id, g.name, g.type])).toEqual([
      [1, 'Income', 'INCOME'], [2, 'Expense', 'EXPENSE'], [3, 'Saving', 'SAVING'], [4, 'Investment', 'INVESTMENT'],
    ]);
    // gli id sono conservati e i caratteri speciali arrivano integri
    const vincite = await target.queryOne<{ groupID: number; description: string; icon: string; priority: number }>('SELECT * FROM category WHERE id = 4');
    expect(vincite).toMatchObject({ groupID: 1, description: 'Vincite, premi', icon: '🌼', priority: 3 });
    expect((await target.query('SELECT * FROM category WHERE description IS NULL')).length).toBeGreaterThan(0);
  });

  it('round-trip: esporto tutto e reimporto in un database vuoto ottenendo gli stessi dati', async () => {
    await insertExpense(f.db, f, { date: '2026-10-03', amount: 600.5, categoryID: f.catEssential, name: 'Affitto' });
    await insertIncome(f.db, f, { date: '2026-10-01', amount: 2000, categoryID: f.catSalary });
    await f.db.execute("INSERT INTO `wealth` (`userID`,`year`,`amount`,`min_amount`,`max_amount`) VALUES (3, 2026, 100, 90, 110.25)");
    const all = IMPORT_TABLES.map((t) => t.table);
    const { files } = await exportDatabaseCsv(f.db, all);
    expect(files).toHaveLength(17);

    const target = await emptyDb();
    const res = await importDatabaseCsv(target, files, all);
    expect(res.tables.expense).toBe(1);
    for (const table of ['user', 'categorygroup', 'category', 'account', 'expense', 'income', 'wealth', 'currency']) {
      const key = table === 'wealth' ? 'userID, year' : table === 'currency' ? 'code' : 'id';
      const a = await f.db.query(`SELECT * FROM \`${table}\` ORDER BY ${key}`);
      const b = await target.query(`SELECT * FROM \`${table}\` ORDER BY ${key}`);
      expect(b, table).toEqual(a);
    }
  });

  it('sostituisce solo le tabelle scelte e lascia intatte le altre', async () => {
    await insertExpense(f.db, f, { date: '2026-10-03', amount: 600, categoryID: f.catEssential, name: 'Originale' });
    const csv = {
      name: 'expense.csv',
      content: `id,userID,categoryID,accountID,name,description,date,amount,currency,createdAt,modifiedAt,tags,isTaxDeductible\n77,3,${f.catEssential},${f.accountA},Importata,,2026-11-01,9.99,EUR,2026-11-01 10:00:00,2026-11-01 10:00:00,,1`,
    };
    const res = await importDatabaseCsv(f.db, [csv], ['expense']);
    expect(res).toEqual({ tables: { expense: 1 }, total: 1 });
    const rows = await f.db.query<{ id: number; name: string; isTaxDeductible: number }>('SELECT id, name, isTaxDeductible FROM expense');
    expect(rows).toEqual([{ id: 77, name: 'Importata', isTaxDeductible: 1 }]);
    expect(await f.db.query('SELECT * FROM account')).toHaveLength(3); // intatte
  });

  it('tutto o niente: un errore di validazione non modifica nulla', async () => {
    await insertExpense(f.db, f, { date: '2026-10-03', amount: 600, categoryID: f.catEssential, name: 'Originale' });
    const good = (await exportDatabaseCsv(f.db, ['account'])).files[0];
    const bad = { name: 'expense.csv', content: 'id,userID\n1,3' };
    await expect(importDatabaseCsv(f.db, [good, bad], ['account', 'expense'])).rejects.toThrow(/nessun dato modificato[\s\S]*expense\.csv: colonne mancanti/);
    expect(await f.db.query('SELECT * FROM expense')).toHaveLength(1);
  });

  it('errore di inserimento (chiave esterna): annulla tutto e indica tabella e record', async () => {
    await insertExpense(f.db, f, { date: '2026-10-03', amount: 600, categoryID: f.catEssential, name: 'Originale' });
    const head = 'id,userID,categoryID,accountID,name,description,date,amount,currency,createdAt,modifiedAt,tags,isTaxDeductible';
    const csv = {
      name: 'expense.csv',
      content: `${head}\n1,3,${f.catEssential},${f.accountA},Ok,,2026-11-01,1,EUR,,,,0\n2,3,9999,${f.accountA},Orfana,,2026-11-01,1,EUR,,,,0`,
    };
    await expect(importDatabaseCsv(f.db, [csv], ['expense'])).rejects.toThrow(/Tabella «expense», record 2: riferimento a un dato inesistente/);
    const rows = await f.db.query<{ name: string }>('SELECT name FROM expense');
    expect(rows.map((r) => r.name)).toEqual(['Originale']);
  });

  it('un campo obbligatorio vuoto e un valore non ammesso danno messaggi chiari', async () => {
    const noName = { name: 'category.csv', content: `id,groupID,name,description,icon,priority,keywords,createdAt,modifiedAt\n1,${f.groupId},,,,0,,,` };
    await expect(importDatabaseCsv(f.db, [noName, { name: 'categorygroup.csv', content: (await exportDatabaseCsv(f.db, ['categorygroup'])).files[0].content }], ['categorygroup', 'category']))
      .rejects.toThrow(/Tabella «category», record 1: campo obbligatorio vuoto \(category\.name\)/);
    const badType = { name: 'categorygroup.csv', content: 'id,name,type\n1,Casa,BOH'.replace('id,name,type', 'id,name,description,icon,color,type,createdAt,modifiedAt').replace('1,Casa,BOH', '1,Casa,,,,BOH,,') };
    await expect(importDatabaseCsv(f.db, [badType, { name: 'category.csv', content: 'id,groupID,name,description,icon,priority,keywords,createdAt,modifiedAt' }], ['categorygroup', 'category']))
      .rejects.toThrow(/valore non ammesso/);
  });

  it('non si può sostituire una tabella lasciando fuori quelle cancellate a cascata', async () => {
    const group = (await exportDatabaseCsv(f.db, ['categorygroup'])).files[0];
    await expect(importDatabaseCsv(f.db, [group], ['categorygroup'])).rejects.toThrow(/eliminerebbe anche i dati di: category/);
    const users = (await exportDatabaseCsv(f.db, ['user'])).files[0];
    await expect(importDatabaseCsv(f.db, [users], ['user'])).rejects.toThrow(/account, accounttransfer, expense/);
    expect(await f.db.query('SELECT * FROM account')).toHaveLength(3); // nulla perso
    expect(() => assertCascadeSafe(['transaction'])).toThrow(/transactionentry/);
    expect(() => assertCascadeSafe(['transaction', 'transactionentry'])).not.toThrow();
  });

  it('non si può sostituire una tabella ancora usata da altre non selezionate', async () => {
    await insertExpense(f.db, f, { date: '2026-10-03', amount: 1, categoryID: f.catEssential });
    const files = (await exportDatabaseCsv(f.db, ['categorygroup', 'category'])).files;
    await expect(importDatabaseCsv(f.db, files, ['categorygroup', 'category'])).rejects.toThrow(/Impossibile sostituire «category»/);
    expect((await f.db.query('SELECT * FROM category')).length).toBe(3);
    expect(await f.db.query('SELECT * FROM expense')).toHaveLength(1);
  });

  it('file mancante per una tabella richiesta e selezioni non valide', async () => {
    await expect(importDatabaseCsv(f.db, [], ['expense'])).rejects.toThrow(/expense\.csv non trovato/);
    await expect(importDatabaseCsv(f.db, [], [])).rejects.toThrow(/almeno una tabella/);
    await expect(importDatabaseCsv(f.db, [], ['nonesiste'])).rejects.toThrow(/sconosciuta/);
  });

  it('ispezione: riconosce i file per nome (anche maiuscolo), segnala errori e ignora gli altri', () => {
    const res = inspectDatabaseCsv([
      { name: 'Category.CSV', content: fixture('category.csv').content },
      { name: 'account.csv', content: 'id,boh\n1,2' },
      { name: 'appunti.csv', content: 'a,b' },
    ]);
    expect(res.ignored).toEqual(['appunti.csv']);
    expect(res.tables.map((t) => t.table)).toEqual(['category', 'account']); // ordine di dipendenza
    expect(res.tables[0]).toMatchObject({ rows: 42, errors: [] });
    expect(res.tables[1].errors[0]).toMatch(/colonne non riconosciute/);
  });
});

describe('API del database in CSV', () => {
  it('flusso completo; dopo l\'import l\'utente corrente esiste sempre', async () => {
    const all = IMPORT_TABLES.map((t) => t.table);
    const source = createApi({ db: f.db, userContext: { getCurrentUserId: () => 3 }, appVersion: '0', dbPath: '' });
    const { files } = await source.exportDatabaseCsv(all);

    const target = await emptyDb();
    const targetApi = createApi({ db: target, userContext: { getCurrentUserId: () => 9 }, appVersion: '0', dbPath: '' });
    expect((await targetApi.listDatabaseTables()).find((t) => t.table === 'user')!.rows).toBe(0);
    const inspection = await targetApi.inspectDatabaseCsv(files.map(({ name, content }) => ({ name, content })));
    expect(inspection.tables.every((t) => t.errors.length === 0)).toBe(true);
    const res = await targetApi.importDatabaseCsv(files.map(({ name, content }) => ({ name, content })), all);
    expect(res.tables.user).toBe(2);
    expect((await target.query('SELECT id FROM user ORDER BY id')).map((r) => r.id)).toEqual([3, 4, 9]);
  });
});
