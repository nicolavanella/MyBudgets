import { describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { runMigrations } from '../src/main/db/migrate';
import { IMPORT_TABLES, SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { exportDatabaseCsv, importDatabaseCsv, inspectDatabaseCsv } from '../src/main/services/dbCsv';
import { importFromDatabase } from '../src/main/services/mysqlImporter';
import { pickEtfOwner } from '../src/main/services/tableReplace';
import { createFixture } from './helpers';

const HEAD_OLD = 'id,data_operazione,operazione,broker,titolo,isin,prezzo,quantita,sub_totale,cambio,commissione,totale,tags';
const ROW_OLD = '1,2026-01-10,ACQUISTO,DEGIRO,iShares,IE00B4L5Y983,100.5,2,201,,1,202,';
const ownersOf = async (db: SqliteDatabase) => (await db.query<{ id: number; userID: number }>('SELECT id, userID FROM etf ORDER BY id')).map((r) => `${r.id}:${r.userID}`);

async function emptyDb() {
  const db = SqliteDatabase.open(':memory:');
  await runMigrations(db, SQLITE_MIGRATIONS);
  return db;
}

describe('proprietario delle operazioni ETF importate (F29)', () => {
  it('pickEtfOwner: l\'utente che importa se c\'è, poi l\'utente 3, poi il primo', () => {
    expect(pickEtfOwner([3, 8, 9], 8)).toBe(8);
    expect(pickEtfOwner([3, 8, 9], 99)).toBe(3);
    expect(pickEtfOwner([5, 8, 9], 99)).toBe(5);
    expect(pickEtfOwner([5, 8, 9])).toBe(5);
    expect(pickEtfOwner([], 3)).toBeNull();
  });

  it('un CSV senza la colonna userID (esportazione di una versione precedente) è assegnato all\'utente che importa', async () => {
    const f = await createFixture();
    const files = [{ name: 'etf.csv', content: `${HEAD_OLD}\n${ROW_OLD}\n` }];
    expect(inspectDatabaseCsv(files).tables[0]).toMatchObject({ table: 'etf', rows: 1, errors: [] });
    await importDatabaseCsv(f.db, files, ['etf'], { defaultUserId: f.otherUserId });
    expect(await ownersOf(f.db)).toEqual([`1:${f.otherUserId}`]);
  });

  it('un CSV con userID lo conserva', async () => {
    const f = await createFixture();
    const content = `id,userID,${HEAD_OLD.split(',').slice(1).join(',')}\n1,3,${ROW_OLD.split(',').slice(1).join(',')}\n2,4,${ROW_OLD.split(',').slice(1).join(',')}`;
    await importDatabaseCsv(f.db, [{ name: 'etf.csv', content }], ['etf'], { defaultUserId: 3 });
    expect(await ownersOf(f.db)).toEqual(['1:3', '2:4']);
  });

  it('un userID inesistente viene rifiutato con un messaggio chiaro e non cambia nulla', async () => {
    const f = await createFixture();
    const content = `id,userID,${HEAD_OLD.split(',').slice(1).join(',')}\n1,999,${ROW_OLD.split(',').slice(1).join(',')}`;
    await expect(importDatabaseCsv(f.db, [{ name: 'etf.csv', content }], ['etf'])).rejects.toThrow(/Tabella «etf», record 1: riferimento a un dato inesistente/);
    expect(await f.db.query('SELECT * FROM etf')).toEqual([]);
  });

  it('una sorgente senza userID (vecchio MySQL): le operazioni vanno all\'utente che importa se tra gli utenti importati, altrimenti al 3, altrimenti al primo', async () => {
    const source = (userIds: number[]) =>
      ({
        dialect: { name: 'sqlite' },
        query: async (sql: string) => {
          if (sql.includes('`user`')) return userIds.map((id) => ({ id, username: `u${id}`, fullname: 'x', email: `u${id}@e.it`, password: '', role: 'user', avatar: null, createdAt: '2026-01-01 00:00:00', modifiedAt: '2026-01-01 00:00:00' }));
          if (sql.includes('`etf`')) return [{ id: 1, data_operazione: '2026-01-10', operazione: 'ACQUISTO', broker: 'DEGIRO', titolo: 'T', isin: 'IE00B4L5Y983', prezzo: 10, quantita: 1, sub_totale: 10, cambio: null, commissione: 0, totale: 10, tags: null }];
          return [];
        },
      }) as never;
    const t1 = await emptyDb();
    await importFromDatabase(source([3, 8]), t1, { defaultUserId: 8 });
    expect(await ownersOf(t1)).toEqual(['1:8']);
    const t2 = await emptyDb();
    await importFromDatabase(source([3, 8]), t2, { defaultUserId: 99 }); // chi importa non è tra gli utenti importati
    expect(await ownersOf(t2)).toEqual(['1:3']);
    const t3 = await emptyDb();
    await importFromDatabase(source([5, 8]), t3);
    expect(await ownersOf(t3)).toEqual(['1:5']);
    const t4 = await emptyDb();
    await expect(importFromDatabase(source([]), t4)).rejects.toThrow(/Nessun utente a cui assegnare le operazioni ETF/);
    expect(await t4.query('SELECT * FROM etf')).toEqual([]);
  });

  it('esportazione e reimportazione del database conservano il proprietario; la tabella etf_prices non esiste più', async () => {
    const f = await createFixture();
    await f.db.execute("INSERT INTO etf (userID,data_operazione,operazione,titolo,isin,prezzo,quantita,sub_totale,totale) VALUES (3,'2026-01-10','ACQUISTO','A','IE00B4L5Y983',1,1,1,1), (4,'2026-01-11','VENDITA','B','IE00BK5BQT80',2,2,4,4)");
    const all = IMPORT_TABLES.map((t) => t.table);
    expect(all).toContain('etf');
    expect(all).toContain('etf_price');
    expect(all).not.toContain('etf_prices');
    const { files } = await exportDatabaseCsv(f.db, all);
    expect(files.find((x) => x.name === 'etf.csv')!.content.split('\r\n')[0]).toContain('userID');
    const target = await emptyDb();
    await importDatabaseCsv(target, files, all, { defaultUserId: 3 });
    expect(await ownersOf(target)).toEqual(['1:3', '2:4']);
    // un vecchio file etf_prices.csv nella cartella viene ignorato
    const inspected = inspectDatabaseCsv([...files, { name: 'etf_prices.csv', content: 'isin,last_price,last_price_date' }]);
    expect(inspected.ignored).toEqual(['etf_prices.csv']);
  });

  it('sostituire gli utenti senza le operazioni ETF è rifiutato (verrebbero eliminate a cascata)', async () => {
    const f = await createFixture();
    const users = (await exportDatabaseCsv(f.db, ['user'])).files;
    await expect(importDatabaseCsv(f.db, users, ['user'])).rejects.toThrow(/etf/);
  });

  it('importazione via API: le operazioni senza proprietario vanno all\'utente connesso', async () => {
    const f = await createFixture();
    const api = createApi({ db: f.db, userContext: { getCurrentUserId: () => f.otherUserId }, appVersion: '0', dbPath: '' });
    await api.importDatabaseCsv([{ name: 'etf.csv', content: `${HEAD_OLD}\n${ROW_OLD}` }], ['etf']);
    expect(await ownersOf(f.db)).toEqual([`1:${f.otherUserId}`]);
  });
});
