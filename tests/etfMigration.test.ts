import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';

/** Database «0.6.0»: schema fino alla migrazione 4, con le vecchie tabelle ETF (senza proprietario). */
async function legacyDb() {
  const db = SqliteDatabase.open(':memory:');
  await runMigrations(db, SQLITE_MIGRATIONS.filter((m) => m.version < 5));
  return db;
}
const addUser = (db: SqliteDatabase, id: number, role: string) =>
  db.execute('INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (?,?,?,?,?,?)', [id, `u${id}`, `u${id}`, `u${id}@e.it`, 'x', role]);
const addEtf = (db: SqliteDatabase, id: number, titolo: string) =>
  db.execute(
    "INSERT INTO `etf` (`id`,`data_operazione`,`operazione`,`broker`,`titolo`,`isin`,`prezzo`,`quantita`,`sub_totale`,`cambio`,`commissione`,`totale`,`tags`) VALUES (?, '2026-01-10','ACQUISTO','DEGIRO',?,'IE00B4L5Y983',100.5,2,201,1.08,1,202,'tag1')",
    [id, titolo],
  );
const owners = async (db: SqliteDatabase) => (await db.query<{ id: number; userID: number }>('SELECT id, userID FROM etf ORDER BY id')).map((r) => [r.id, r.userID]);

describe('migrazione 5: ETF per utente, etf_price con ticker opzionale, etf_prices eliminata (F29)', () => {
  it('le operazioni esistenti vanno all\'utente 3 se esiste, conservando id e valori', async () => {
    const db = await legacyDb();
    await addUser(db, 1, 'user');
    await addUser(db, 3, 'user');
    await addUser(db, 7, 'admin');
    await addEtf(db, 10, 'Uno');
    await addEtf(db, 20, 'Due');
    await runMigrations(db, SQLITE_MIGRATIONS);
    expect(await owners(db)).toEqual([[10, 3], [20, 3]]);
    expect(await db.queryOne('SELECT * FROM etf WHERE id = 10')).toMatchObject({
      titolo: 'Uno', isin: 'IE00B4L5Y983', prezzo: 100.5, quantita: 2, sub_totale: 201, cambio: 1.08, commissione: 1, totale: 202, tags: 'tag1', broker: 'DEGIRO', operazione: 'ACQUISTO',
    });
    await db.close();
  });

  it('senza utente 3: al primo amministratore; senza amministratori: al primo utente', async () => {
    const withAdmin = await legacyDb();
    await addUser(withAdmin, 5, 'user');
    await addUser(withAdmin, 9, ' Admin ');
    await addUser(withAdmin, 12, 'admin');
    await addEtf(withAdmin, 1, 'X');
    await runMigrations(withAdmin, SQLITE_MIGRATIONS);
    expect(await owners(withAdmin)).toEqual([[1, 9]]);

    const noAdmin = await legacyDb();
    await addUser(noAdmin, 8, 'user');
    await addUser(noAdmin, 6, 'utente');
    await addEtf(noAdmin, 1, 'X');
    await runMigrations(noAdmin, SQLITE_MIGRATIONS);
    expect(await owners(noAdmin)).toEqual([[1, 6]]);
  });

  it('operazioni senza alcun utente: si crea l\'account segnaposto «utente3» (reclamabile) e nulla va perso', async () => {
    const db = await legacyDb();
    await addEtf(db, 4, 'Orfana');
    await runMigrations(db, SQLITE_MIGRATIONS);
    expect(await owners(db)).toEqual([[4, 3]]);
    expect(await db.queryOne('SELECT id, username, password, role FROM user')).toEqual({ id: 3, username: 'utente3', password: '', role: 'admin' });
    await db.close();
  });

  it('senza operazioni non si crea nessun utente', async () => {
    const db = await legacyDb();
    await runMigrations(db, SQLITE_MIGRATIONS);
    expect(await db.query('SELECT * FROM user')).toEqual([]);
    await db.close();
  });

  it('etf: userID obbligatorio e con chiave esterna, vincolo sul tipo, indici e cancellazione a cascata', async () => {
    const db = await legacyDb();
    await addUser(db, 3, 'admin');
    await addUser(db, 4, 'user');
    await addEtf(db, 1, 'Mia');
    await runMigrations(db, SQLITE_MIGRATIONS);
    const insert = (userID: number | null, operazione = 'ACQUISTO') =>
      db.execute("INSERT INTO `etf` (`userID`,`data_operazione`,`operazione`,`titolo`,`isin`,`prezzo`,`quantita`,`sub_totale`,`totale`) VALUES (?,'2026-02-01',?,'T','IE00B4L5Y983',1,1,1,1)", [userID, operazione]);
    await expect(insert(null)).rejects.toThrow(/NOT NULL/i);
    await expect(insert(999)).rejects.toThrow(/FOREIGN KEY/i);
    await expect(insert(4, 'REGALO')).rejects.toThrow(/CHECK/i);
    const added = await insert(4);
    expect(added.lastInsertId).toBeGreaterThan(1); // la numerazione prosegue
    const indexes = (await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='etf'")).map((r) => r.name);
    expect(indexes).toEqual(expect.arrayContaining(['idx_etf_isin', 'idx_etf_user_date']));
    await db.execute('DELETE FROM `user` WHERE `id` = 4');
    expect(await owners(db)).toEqual([[1, 3]]); // le operazioni dell'utente 4 spariscono con lui
    await db.close();
  });

  it('etf_price: dati conservati; prezzo e data ora facoltativi (si può salvare solo il ticker)', async () => {
    const db = await legacyDb();
    await db.execute("INSERT INTO `etf_price` (`isin`,`price`,`price_date`,`currency`,`symbol`,`exchange`) VALUES ('IE00B4L5Y983', 123.4567, '2026-11-12', 'EUR', 'SWDA.MI', 'Milan')");
    await expect(db.execute("INSERT INTO `etf_price` (`isin`,`symbol`) VALUES ('IE00BK5BQT80','VWCE.MI')")).rejects.toThrow(/NOT NULL/i); // prima: obbligatori
    await runMigrations(db, SQLITE_MIGRATIONS);
    expect(await db.queryOne("SELECT * FROM etf_price WHERE isin = 'IE00B4L5Y983'")).toMatchObject({ price: 123.4567, price_date: '2026-11-12', currency: 'EUR', symbol: 'SWDA.MI', exchange: 'Milan' });
    await db.execute("INSERT INTO `etf_price` (`isin`,`symbol`) VALUES ('IE00BK5BQT80','VWCE.MI')");
    expect(await db.queryOne("SELECT price, price_date, symbol FROM etf_price WHERE isin = 'IE00BK5BQT80'")).toEqual({ price: null, price_date: null, symbol: 'VWCE.MI' });
    await expect(db.execute("INSERT INTO `etf_price` (`isin`) VALUES ('IE00BK5BQT80')")).rejects.toThrow(/UNIQUE|PRIMARY/i);
    await db.close();
  });

  it('elimina la tabella duplicata etf_prices (anche con dati) e la migrazione è idempotente', async () => {
    const db = await legacyDb();
    await db.execute("INSERT INTO `etf_prices` (`isin`,`last_price`,`last_price_date`) VALUES ('IE00B4L5Y983', 99, '2026-11-01')");
    expect(await runMigrations(db, SQLITE_MIGRATIONS)).toEqual([5, 6, 7, 8, 9]);
    const names = (await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")).map((r) => r.name);
    expect(names).not.toContain('etf_prices');
    expect(names).toEqual(expect.arrayContaining(['etf', 'etf_price']));
    expect(names).not.toContain('etf_new');
    expect(names).not.toContain('etf_price_new');
    expect(await runMigrations(db, SQLITE_MIGRATIONS)).toEqual([]);
    await db.close();
  });
});
