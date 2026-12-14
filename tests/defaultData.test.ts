import { join } from 'node:path';
import { mkdtempSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { IMPORT_TABLES, SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { runMigrations } from '../src/main/db/migrate';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { applyDefaultData, DEFAULT_DATA_MARKER } from '../src/main/services/defaultData';
import { parseTableCsv } from '../src/main/services/dbCsv';
import { readFileSync } from 'node:fs';

const DEFAULTS = join(__dirname, '..', 'resources', 'defaults');

async function freshDb() {
  const db = SqliteDatabase.open(':memory:');
  await runMigrations(db, SQLITE_MIGRATIONS);
  return db;
}

describe('dati di default al primo avvio (F21)', () => {
  it('i file di default sono validi e hanno i contenuti attesi', () => {
    const read = (t: string) => parseTableCsv(IMPORT_TABLES.find((x) => x.table === t)!, readFileSync(join(DEFAULTS, `${t}.csv`), 'utf8'));
    for (const [table, rows] of [['categorygroup', 4], ['category', 29], ['currency', 4]] as const) {
      const { errors, rows: parsed } = read(table);
      expect(errors, table).toEqual([]);
      expect(parsed).toHaveLength(rows);
    }
  });

  it('su un database nuovo carica valute, 4 gruppi e 29 categorie con gli id del file', async () => {
    const db = await freshDb();
    const res = await applyDefaultData(db, DEFAULTS);
    expect(res).toMatchObject({ applied: true, groups: 4, categories: 29 });

    const groups = await db.query<{ id: number; name: string; type: string; icon: string; color: string }>('SELECT id, name, type, icon, color FROM categorygroup ORDER BY id');
    expect(groups.map((g) => [g.id, g.name, g.type])).toEqual([
      [1, 'Income', 'INCOME'], [2, 'Expense', 'EXPENSE'], [3, 'Saving', 'SAVING'], [4, 'Investment', 'INVESTMENT'],
    ]);
    expect(groups[0]).toMatchObject({ icon: 'income', color: '#198754' });

    const byGroup = await db.query<{ groupID: number; n: number }>('SELECT groupID, COUNT(*) AS n FROM category GROUP BY groupID ORDER BY groupID');
    expect(byGroup).toEqual([{ groupID: 1, n: 4 }, { groupID: 2, n: 18 }, { groupID: 3, n: 3 }, { groupID: 4, n: 4 }]);
    const first = await db.queryOne('SELECT * FROM category WHERE id = 1');
    expect(first).toMatchObject({ name: 'Stipendio', icon: '💶', priority: 0, keywords: 'stipendio,lavoro' });
    await db.close();
  });

  it('le valute di default sostituiscono quelle seminate dalla migrazione (nomi e tassi del file)', async () => {
    const db = await freshDb();
    expect(await db.query('SELECT * FROM currency WHERE exchangeRateToBase IS NOT NULL')).toHaveLength(0); // solo seme
    await applyDefaultData(db, DEFAULTS);
    const rows = await db.query<{ code: string; name: string; symbol: string; exchangeRateToBase: number | null }>('SELECT code, name, symbol, exchangeRateToBase FROM currency ORDER BY code');
    expect(rows).toEqual([
      { code: 'CHF', name: 'Franco svizzero', symbol: 'CHF', exchangeRateToBase: null },
      { code: 'EUR', name: 'Euro', symbol: '€', exchangeRateToBase: 1 },
      { code: 'GBP', name: 'British Pound', symbol: '£', exchangeRateToBase: 0.85 },
      { code: 'USD', name: 'US Dollar', symbol: '$', exchangeRateToBase: 1.08 },
    ]);
    await db.close();
  });

  it('è eseguito una volta sola: cancellando dei dati i default NON tornano', async () => {
    const db = await freshDb();
    await applyDefaultData(db, DEFAULTS);
    await db.execute('DELETE FROM category WHERE id = 1');
    const second = await applyDefaultData(db, DEFAULTS);
    expect(second).toEqual({ applied: false, groups: 0, categories: 0, currencies: 0 });
    expect(await db.query('SELECT * FROM category')).toHaveLength(28);
    expect(await db.queryOne('SELECT value FROM app_settings WHERE key = ?', [DEFAULT_DATA_MARKER])).toBeDefined();
    await db.close();
  });

  it('non tocca gruppi e categorie già presenti (database in uso o importato)', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO categorygroup (id, name, type) VALUES (1, 'Mio gruppo', 'EXPENSE')");
    await db.execute("INSERT INTO category (id, groupID, name) VALUES (1, 1, 'Mia categoria')");
    const res = await applyDefaultData(db, DEFAULTS);
    expect(res).toMatchObject({ applied: true, groups: 0, categories: 0 });
    expect((await db.query<{ name: string }>('SELECT name FROM categorygroup')).map((r) => r.name)).toEqual(['Mio gruppo']);
    expect((await db.query<{ name: string }>('SELECT name FROM category')).map((r) => r.name)).toEqual(['Mia categoria']);
    await db.close();
  });

  it('gruppi e categorie sono un insieme: se esistono solo i gruppi non si aggiungono categorie', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO categorygroup (id, name) VALUES (7, 'Solo gruppo')");
    await applyDefaultData(db, DEFAULTS);
    expect(await db.query('SELECT * FROM category')).toHaveLength(0);
    await db.close();
  });

  it('valute già con un tasso restano intatte; quelle mancanti vengono aggiunte', async () => {
    const db = await freshDb();
    await db.execute('DELETE FROM currency WHERE code = ?', ['GBP']);
    await db.execute("UPDATE currency SET name = 'Il mio dollaro', exchangeRateToBase = 1.5, exchangeRateDate = '2026-05-01 00:00:00' WHERE code = 'USD'");
    await applyDefaultData(db, DEFAULTS);
    const usd = await db.queryOne('SELECT name, exchangeRateToBase FROM currency WHERE code = ?', ['USD']);
    expect(usd).toEqual({ name: 'Il mio dollaro', exchangeRateToBase: 1.5 });
    expect(await db.queryOne('SELECT name FROM currency WHERE code = ?', ['GBP'])).toEqual({ name: 'British Pound' });
    await db.close();
  });

  it('un file di default rotto non lascia dati a metà né il marcatore', async () => {
    const db = await freshDb();
    const dir = mkdtempSync(join(tmpdir(), 'defaults-'));
    for (const f of ['category.csv', 'currency.csv']) copyFileSync(join(DEFAULTS, f), join(dir, f));
    writeFileSync(join(dir, 'categorygroup.csv'), 'id,name\n1,Solo due colonne');
    await expect(applyDefaultData(db, dir)).rejects.toThrow(/File di default non valido/);
    expect(await db.query('SELECT * FROM categorygroup')).toHaveLength(0);
    expect(await db.query("SELECT * FROM app_settings WHERE key NOT LIKE 'columns.default:%'")).toHaveLength(0); // restano solo i predefiniti delle colonne
    await db.close();
  });

  it('i default valgono per tutti gli utenti (tabelle condivise)', async () => {
    const db = await freshDb();
    await applyDefaultData(db, DEFAULTS);
    expect((await db.queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM category'))!.n).toBe(29);
    expect(IMPORT_TABLES.find((t) => t.table === 'category')!.columns.some((c) => c.name === 'userID')).toBe(false);
    await db.close();
  });
});
