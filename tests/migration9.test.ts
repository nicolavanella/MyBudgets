import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/main/db/migrate';
import { IMPORT_TABLES, SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { exportDatabaseCsv, importDatabaseCsv } from '../src/main/services/dbCsv';
import { createFixture } from './helpers';

const tables = async (db: SqliteDatabase) => (await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);

describe('migrazione 9: transaction e transactionentry rimosse (F43)', () => {
  it('su un database esistente elimina le due tabelle (anche con dati) e non tocca il resto', async () => {
    const db = SqliteDatabase.open(':memory:');
    await runMigrations(db, SQLITE_MIGRATIONS.filter((m) => m.version < 9));
    await db.execute("INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (3,'m','m','m@t.it','x','user')");
    await db.execute("INSERT INTO `account` (`userID`,`name`,`currency`,`start_amount`) VALUES (3,'Vecchio','EUR',10)");
    expect(await tables(db)).toEqual(expect.arrayContaining(['transaction', 'transactionentry']));
    await db.execute("INSERT INTO `transaction` (`userID`,`type`,`name`,`transactionDate`,`currency`) VALUES (3,'EXPENSE','t','2026-01-01','EUR')");
    expect(await runMigrations(db, SQLITE_MIGRATIONS)).toEqual([9]);
    const after = await tables(db);
    expect(after).not.toContain('transaction');
    expect(after).not.toContain('transactionentry');
    expect(await db.queryOne('SELECT name, start_amount FROM account')).toEqual({ name: 'Vecchio', start_amount: 10 });
    expect(await runMigrations(db, SQLITE_MIGRATIONS)).toEqual([]); // idempotente
    await db.close();
  });

  it('un database nuovo non le ha; l\'elenco delle tabelle esportabili ne ha 17', async () => {
    const f = await createFixture();
    const names = await tables(f.db);
    expect(names).not.toContain('transaction');
    expect(names).not.toContain('transactionentry');
    expect(IMPORT_TABLES).toHaveLength(17);
    expect(IMPORT_TABLES.some((t) => t.table.startsWith('transaction'))).toBe(false);
  });

  it('un CSV esportato con la versione precedente (con transaction.csv e transactionentry.csv) si importa: i file sconosciuti sono ignorati', async () => {
    const f = await createFixture();
    const all = IMPORT_TABLES.map((t) => t.table);
    const { files } = await exportDatabaseCsv(f.db, all);
    const withOld = [
      ...files,
      { name: 'transaction.csv', content: 'id,userID,type,name\r\n1,3,x,t' },
      { name: 'transactionentry.csv', content: 'id,transactionID,accountID\r\n1,1,1' },
    ];
    const target = SqliteDatabase.open(':memory:');
    await runMigrations(target, SQLITE_MIGRATIONS);
    const res = await importDatabaseCsv(target, withOld, all, { defaultUserId: 3 });
    expect(JSON.stringify(res)).not.toMatch(/transaction/);
    expect((await target.query('SELECT * FROM account')).length).toBeGreaterThan(0);
  });

  it('i predefiniti delle colonne sono creati una sola volta e non sovrascrivono una scelta già modificata', async () => {
    const db = SqliteDatabase.open(':memory:');
    await runMigrations(db, SQLITE_MIGRATIONS.filter((m) => m.version < 9));
    await db.execute("INSERT INTO app_settings (key, value) VALUES ('columns.default:income', '[\"description\"]')");
    await runMigrations(db, SQLITE_MIGRATIONS);
    expect(await db.queryOne("SELECT value FROM app_settings WHERE key = 'columns.default:income'")).toEqual({ value: '["description"]' });
    expect((await db.query("SELECT key FROM app_settings WHERE key LIKE 'columns.default:%'")).length).toBe(7);
    await db.close();
  });
});
