import { beforeEach, describe, expect, it } from 'vitest';
import { assertAdmin, isAdmin } from '../src/main/auth/permissions';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';

let db: SqliteDatabase;
const addUser = (id: number, role: string) =>
  db.execute('INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (?,?,?,?,?,?)', [id, `u${id}`, `u${id}`, `u${id}@e.it`, 'x', role]);

beforeEach(async () => {
  db = SqliteDatabase.open(':memory:');
  await runMigrations(db, SQLITE_MIGRATIONS);
});

describe('permessi: funzioni sull\'intero database (F25)', () => {
  it('l\'amministratore (ruolo «admin», anche con maiuscole o spazi) è ammesso', async () => {
    await addUser(1, ' Admin ');
    await addUser(2, 'user');
    expect(await isAdmin(db, 1)).toBe(true);
    await expect(assertAdmin(db, 1)).resolves.toBeUndefined();
  });

  it('un utente normale è escluso se esiste almeno un amministratore', async () => {
    await addUser(1, 'admin');
    await addUser(2, 'user');
    expect(await isAdmin(db, 2)).toBe(false);
    await expect(assertAdmin(db, 2)).rejects.toMatchObject({ code: 'FORBIDDEN', message: 'Funzione riservata agli amministratori' });
    expect(await isAdmin(db, 999)).toBe(false);
  });

  it('se NON esiste alcun amministratore la funzione è aperta a tutti (nessuno resta bloccato)', async () => {
    await addUser(1, 'user');
    await addUser(2, 'utente');
    expect(await isAdmin(db, 1)).toBe(true);
    expect(await isAdmin(db, 2)).toBe(true);
  });

  it('appena esiste un amministratore, gli altri perdono l\'accesso', async () => {
    await addUser(1, 'user');
    expect(await isAdmin(db, 1)).toBe(true);
    await addUser(2, 'admin');
    expect(await isAdmin(db, 1)).toBe(false);
  });
});
