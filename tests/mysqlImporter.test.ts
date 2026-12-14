import { describe, expect, it } from 'vitest';
import { importFromDatabase } from '../src/main/services/mysqlImporter';
import { IMPORT_TABLES } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { createFixture, insertExpense, insertIncome } from './helpers';

/**
 * La sorgente reale è MySQL; nei test la simuliamo con un secondo database
 * SQLite che espone la stessa interfaccia `Database` (il codice di import
 * non dipende dal tipo di database sorgente).
 */
describe('importazione da database sorgente (F12)', () => {
  async function buildSource() {
    const f = await createFixture();
    await insertExpense(f.db, f, { date: '2026-10-03', amount: 600, categoryID: f.catEssential, name: 'Affitto' });
    await insertIncome(f.db, f, { date: '2026-10-01', amount: 2000, categoryID: f.catSalary });
    await f.db.execute("INSERT INTO `wealth` (`userID`,`year`,`amount`,`min_amount`,`max_amount`) VALUES (3, 2026, 100, 90, 110)");
    await f.db.execute(
      "INSERT INTO `etf` (`userID`,`data_operazione`,`operazione`,`titolo`,`isin`,`prezzo`,`quantita`,`sub_totale`,`totale`) VALUES (3,'2026-01-02','ACQUISTO','Test ETF','IE00B4L5Y983',10,2,20,20)",
    );
    return f;
  }

  async function emptyTarget() {
    const db = SqliteDatabase.open(':memory:');
    await runMigrations(db, SQLITE_MIGRATIONS);
    return db;
  }

  it('copia tutte le tabelle conservando gli id', async () => {
    const src = await buildSource();
    const target = await emptyTarget();
    const res = await importFromDatabase(src.db, target);

    expect(res.tables.expense).toBe(1);
    expect(res.tables.user).toBe(2);
    expect(res.tables.etf).toBe(1);
    expect(res.total).toBeGreaterThan(10);
    expect(Object.keys(res.tables)).toEqual(IMPORT_TABLES.map((t) => t.table));

    const exp = await target.queryOne<{ id: number; amount: number; userID: number }>('SELECT * FROM expense');
    const srcExp = await src.db.queryOne<{ id: number; amount: number }>('SELECT * FROM expense');
    expect(exp).toMatchObject({ id: srcExp!.id, amount: 600, userID: 3 });
    expect(await target.query('SELECT * FROM category')).toHaveLength(3);
  });

  it('sostituisce i dati esistenti (comprese le valute di base)', async () => {
    const src = await buildSource();
    const target = await createFixture();
    await insertExpense(target.db, target, { date: '2020-01-01', amount: 1, categoryID: target.catExtra, name: 'da sostituire' });
    await importFromDatabase(src.db, target.db);
    const names = (await target.db.query<{ name: string }>('SELECT name FROM expense')).map((r) => r.name);
    expect(names).toEqual(['Affitto']);
  });

  it('dopo l\'import i nuovi inserimenti continuano la numerazione', async () => {
    const src = await buildSource();
    const target = await emptyTarget();
    await importFromDatabase(src.db, target);
    const maxBefore = (await target.queryOne<{ m: number }>('SELECT MAX(id) AS m FROM expense'))!.m;
    const res = await target.execute(
      "INSERT INTO expense (userID,categoryID,accountID,name,date,amount,currency) VALUES (3,1,1,'nuova','2026-11-01',1,'EUR')",
    );
    expect(res.lastInsertId).toBeGreaterThan(maxBefore);
  });

  it('è atomica: se la copia fallisce il database di destinazione resta com\'era', async () => {
    const src = await buildSource();
    // Sorgente corrotta: una spesa che punta a una categoria inesistente.
    await src.db.execute('PRAGMA foreign_keys = OFF');
    await src.db.execute('UPDATE expense SET categoryID = 9999');
    const target = await createFixture();
    await insertExpense(target.db, target, { date: '2020-01-01', amount: 1, categoryID: target.catExtra, name: 'originale' });

    await expect(importFromDatabase(src.db, target.db)).rejects.toThrow();
    const names = (await target.db.query<{ name: string }>('SELECT name FROM expense')).map((r) => r.name);
    expect(names).toEqual(['originale']);
    expect(await target.db.query('SELECT * FROM user')).toHaveLength(2);
  });

  it('converte date, valori nulli e tipi non nativi', async () => {
    const target = await emptyTarget();
    const fakeSource = {
      dialect: target.dialect,
      query: async (sql: string) => {
        if (sql.includes('`user`')) {
          return [{ id: 3, username: 'u', fullname: 'U', email: 'u@x.it', password: 'p', role: 'r', avatar: undefined, createdAt: new Date('2026-10-01T09:00:00Z'), modifiedAt: 10n }];
        }
        return [];
      },
    } as never;
    await importFromDatabase(fakeSource, target);
    const u = await target.queryOne<{ avatar: unknown; createdAt: string; modifiedAt: number }>('SELECT * FROM user');
    expect(u!.avatar).toBeNull();
    expect(u!.createdAt).toBe('2026-10-01 09:00:00');
    expect(Number(u!.modifiedAt)).toBe(10); // bigint convertito in numero
  });

  it('classifica i gruppi di categorie quando la sorgente (MySQL) non ha la colonna type', async () => {
    const target = await emptyTarget();
    const mysqlLike = {
      dialect: target.dialect,
      query: async (sql: string) => {
        if (sql.includes('`categorygroup`')) {
          // come il vecchio DB: nessuna colonna `type`
          return [
            { id: 1, name: 'Income', description: null, icon: null, color: null, createdAt: '2026-01-01 00:00:00', modifiedAt: '2026-01-01 00:00:00' },
            { id: 2, name: 'Expense', description: null, icon: null, color: null, createdAt: '2026-01-01 00:00:00', modifiedAt: '2026-01-01 00:00:00' },
            { id: 3, name: 'Saving', description: null, icon: null, color: null, createdAt: '2026-01-01 00:00:00', modifiedAt: '2026-01-01 00:00:00' },
            { id: 4, name: 'Investment', description: null, icon: null, color: null, createdAt: '2026-01-01 00:00:00', modifiedAt: '2026-01-01 00:00:00' },
            { id: 7, name: 'Altro gruppo', description: null, icon: null, color: null, createdAt: '2026-01-01 00:00:00', modifiedAt: '2026-01-01 00:00:00' },
          ];
        }
        return [];
      },
    } as never;
    await importFromDatabase(mysqlLike, target);
    const rows = await target.query<{ id: number; type: string }>('SELECT id, type FROM categorygroup ORDER BY id');
    expect(rows).toEqual([
      { id: 1, type: 'INCOME' }, { id: 2, type: 'EXPENSE' }, { id: 3, type: 'SAVING' }, { id: 4, type: 'INVESTMENT' }, { id: 7, type: 'ANY' },
    ]);
  });
});
