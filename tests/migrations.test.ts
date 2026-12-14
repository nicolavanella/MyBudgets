import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { createFixture } from './helpers';

const EXPECTED_TABLES = [
  'account', 'accounttransfer', 'category', 'categorygroup', 'crypto', 'crypto_price', 'currency', 'etf', 'etf_price',
  'expense', 'income', 'investment', 'payers', 'saving', 'transaction', 'transactionentry', 'user', 'wealth',
];

describe('migrazioni', () => {
  it('creano tutte le tabelle del DB MySQL originale', async () => {
    const db = SqliteDatabase.open(':memory:');
    await runMigrations(db, SQLITE_MIGRATIONS);
    const rows = await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    const names = rows.map((r) => r.name);
    for (const t of EXPECTED_TABLES) expect(names).toContain(t);
    await db.close();
  });

  it('sono idempotenti: la seconda esecuzione non applica nulla', async () => {
    const db = SqliteDatabase.open(':memory:');
    const first = await runMigrations(db, SQLITE_MIGRATIONS);
    const second = await runMigrations(db, SQLITE_MIGRATIONS);
    expect(first).toEqual(SQLITE_MIGRATIONS.map((m) => m.version));
    expect(second).toEqual([]);
    await db.close();
  });

  it('una migrazione fallita viene annullata per intero', async () => {
    const db = SqliteDatabase.open(':memory:');
    await expect(
      runMigrations(db, [{ version: 1, name: 'rotta', statements: ['CREATE TABLE ok (a INTEGER)', 'CREATE TABLE ok (a INTEGER)'] }]),
    ).rejects.toThrow();
    const rows = await db.query("SELECT name FROM sqlite_master WHERE name = 'ok'");
    expect(rows).toHaveLength(0);
    await db.close();
  });

  it('inseriscono le valute di base', async () => {
    const { db } = await createFixture();
    const codes = (await db.query<{ code: string }>('SELECT code FROM currency ORDER BY code')).map((r) => r.code);
    expect(codes).toEqual(['CHF', 'EUR', 'GBP', 'USD']);
  });

  it('attivano le chiavi esterne (come MySQL)', async () => {
    const f = await createFixture();
    await expect(
      f.db.execute('INSERT INTO `account` (`userID`,`name`,`currency`) VALUES (?,?,?)', [999, 'orfano', 'EUR']),
    ).rejects.toThrow(/FOREIGN KEY/i);
  });
});

describe('SqliteDatabase', () => {
  it('rollback della transazione se la funzione lancia', async () => {
    const f = await createFixture();
    await expect(
      f.db.transaction(async (tx) => {
        await tx.execute('INSERT INTO `categorygroup` (`name`) VALUES (?)', ['Temporaneo']);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const rows = await f.db.query('SELECT * FROM `categorygroup` WHERE `name` = ?', ['Temporaneo']);
    expect(rows).toHaveLength(0);
  });

  it('serializza transazioni concorrenti senza intrecciarle', async () => {
    const f = await createFixture();
    const run = (name: string) =>
      f.db.transaction(async (tx) => {
        await tx.execute('INSERT INTO `categorygroup` (`name`) VALUES (?)', [name]);
        await new Promise((r) => setTimeout(r, 5));
        await tx.execute('INSERT INTO `categorygroup` (`name`) VALUES (?)', [`${name}-2`]);
      });
    await Promise.all([run('A'), run('B'), run('C')]);
    const rows = await f.db.query<{ name: string }>('SELECT name FROM `categorygroup` WHERE name != ? ORDER BY id', ['Casa']);
    expect(rows.map((r) => r.name)).toEqual(['A', 'A-2', 'B', 'B-2', 'C', 'C-2']);
  });

  it('converte boolean e undefined nei parametri', async () => {
    const f = await createFixture();
    const row = await f.db.queryOne<{ a: number; b: null }>('SELECT ? AS a, ? AS b', [true, undefined]);
    expect(row).toEqual({ a: 1, b: null });
  });
});
