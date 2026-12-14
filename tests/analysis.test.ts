import { beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { AnalysisService, MAX_ROWS } from '../src/main/services/analysis';
import { parseCsv } from '../src/main/services/csv';
import { FixedUserContext } from '../src/main/userContext';
import { createFixture, type Fixture } from './helpers';

let f: Fixture;
let svc: AnalysisService;
beforeEach(async () => { f = await createFixture(); svc = new AnalysisService(f.db, () => new Date('2026-12-12T10:00:00Z')); });

const rejects = (sql: string, message: RegExp) => expect(svc.run(sql)).rejects.toThrow(message);

describe('Analisi: esecuzione delle query (F37)', () => {
  it('SELECT: colonne, righe e tempo; i valori restano numeri e testo', async () => {
    const r = await svc.run("SELECT 1 AS uno, 'due' AS due, NULL AS nulla, 2.5 AS decimale");
    expect(r.columns).toEqual(['uno', 'due', 'nulla', 'decimale']);
    expect(r.rows).toEqual([[1, 'due', null, 2.5]]);
    expect(r.truncated).toBe(false);
    expect(r.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('legge le tabelle dell\'app, anche con WITH, JOIN e funzioni di aggregazione', async () => {
    const r = await svc.run('SELECT name FROM account ORDER BY id');
    expect(r.rows.length).toBeGreaterThanOrEqual(2);
    const w = await svc.run('WITH n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 5) SELECT SUM(x) AS somma FROM n');
    expect(w.rows).toEqual([[15]]);
  });

  it('accetta commenti iniziali, maiuscole e il punto e virgola finale', async () => {
    expect((await svc.run('-- conto le righe\n/* e poi */ select count(*) as n from user;')).columns).toEqual(['n']);
  });

  it('una query senza risultati restituisce le colonne e nessuna riga', async () => {
    const r = await svc.run("SELECT id, name FROM account WHERE name = 'non esiste'");
    expect(r.columns).toEqual(['id', 'name']);
    expect(r.rows).toEqual([]);
  });

  it('taglia a `limit` righe e lo segnala', async () => {
    const sql = 'WITH n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 50) SELECT x FROM n';
    const cut = await svc.run(sql, 10);
    expect(cut.rows).toHaveLength(10);
    expect(cut.truncated).toBe(true);
    expect(cut.limit).toBe(10);
    const whole = await svc.run(sql, 50);
    expect(whole.rows).toHaveLength(50);
    expect(whole.truncated).toBe(false);
    expect(MAX_ROWS).toBe(10_000);
  });

  it('i BLOB sono mostrati come testo descrittivo', async () => {
    expect((await svc.run("SELECT x'0102ff' AS b")).rows).toEqual([['[BLOB 3 byte]']]);
  });

  describe('sola lettura', () => {
    it.each([
      ["INSERT INTO currency (code, name, symbol) VALUES ('ZZZ','Z','z')", /SELECT o WITH/],
      ["UPDATE account SET name = 'x'", /SELECT o WITH/],
      ['DELETE FROM account', /SELECT o WITH/],
      ['DROP TABLE account', /SELECT o WITH/],
      ["ATTACH DATABASE ':memory:' AS x", /SELECT o WITH/],
      ['PRAGMA query_only = OFF', /SELECT o WITH/],
      ['', /Scrivi una query/],
    ])('rifiuta %s', async (sql, message) => {
      await rejects(sql, message);
    });

    it('rifiuta più istruzioni, anche se la prima è una SELECT', async () => {
      await rejects("SELECT 1; DELETE FROM account", /una sola query/);
      expect((await f.db.query('SELECT id FROM account')).length).toBeGreaterThan(0);
    });

    it('rifiuta un WITH che scrive e non modifica nulla', async () => {
      await rejects("WITH x AS (SELECT 1) INSERT INTO currency (code, name, symbol) VALUES ('ZZZ','Z','z')", /query di lettura|Errore SQL/);
      expect(await f.db.query("SELECT * FROM currency WHERE code = 'ZZZ'")).toEqual([]);
    });

    it('dopo un rifiuto la connessione resta utilizzabile per le scritture normali', async () => {
      await rejects('PRAGMA query_only = OFF', /SELECT o WITH/);
      await svc.run('SELECT 1');
      await f.db.execute("INSERT INTO currency (code, name, symbol) VALUES ('ZZZ','Z','z')");
      expect(await f.db.query("SELECT code FROM currency WHERE code = 'ZZZ'")).toHaveLength(1);
    });

    it('errori SQL e query troppo lunghe hanno messaggi chiari', async () => {
      await rejects('SELECT * FROM tabella_inesistente', /Errore SQL: .*tabella_inesistente/);
      await rejects('SELECT FROM', /Errore SQL/);
      await rejects(`SELECT '${'a'.repeat(21_000)}'`, /troppo lunga/);
      await expect(svc.run(5 as never)).rejects.toThrow(/Scrivi una query/);
    });
  });

  it('esportazione CSV: intestazione e righe dei risultati', async () => {
    const out = await svc.exportCsv("SELECT 1 AS a, 'x,y' AS b UNION ALL SELECT 2, 'z'");
    expect(out.count).toBe(2);
    expect(out.suggestedName).toBe('analisi-2026-12-12.csv');
    expect(parseCsv(out.csv)).toEqual([['a', 'b'], ['1', 'x,y'], ['2', 'z']]);
  });

  it('lo schema elenca le tabelle con le colonne (comprese quelle nuove)', async () => {
    const schema = await svc.schema();
    const names = schema.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['account', 'expense', 'crypto', 'saved_query']));
    expect(names.some((n) => n.startsWith('sqlite_'))).toBe(false);
    expect(schema.find((t) => t.name === 'account')!.columns.map((c) => c.name)).toEqual(expect.arrayContaining(['useForIncome', 'isDefaultSaving']));
  });
});

describe('Analisi: query salvate', () => {
  it('salva, elenca (per nome) e rilegge', async () => {
    await svc.save(f.userId, 'Zeta', 'SELECT 2');
    const a = await svc.save(f.userId, 'alfa', 'SELECT 1');
    expect(a).toMatchObject({ name: 'alfa', sql: 'SELECT 1' });
    expect((await svc.listSaved(f.userId)).map((q) => q.name)).toEqual(['alfa', 'Zeta']);
  });

  it('lo stesso nome (senza distinguere le maiuscole) sostituisce la query', async () => {
    const first = await svc.save(f.userId, 'Mia', 'SELECT 1');
    const second = await svc.save(f.userId, 'mia', 'SELECT 2');
    expect(second.id).toBe(first.id);
    expect(await svc.listSaved(f.userId)).toEqual([expect.objectContaining({ name: 'mia', sql: 'SELECT 2' })]);
  });

  it('ogni utente vede e cancella solo le proprie query', async () => {
    const mine = await svc.save(f.userId, 'Privata', 'SELECT 1');
    await svc.save(f.otherUserId, 'Privata', 'SELECT 9');
    expect(await svc.listSaved(f.userId)).toHaveLength(1);
    await expect(svc.deleteSaved(f.otherUserId, mine.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await svc.deleteSaved(f.userId, mine.id);
    expect(await svc.listSaved(f.userId)).toEqual([]);
    expect(await svc.listSaved(f.otherUserId)).toHaveLength(1);
  });

  it('valida nome e testo: si salvano solo query di lettura', async () => {
    await expect(svc.save(f.userId, '  ', 'SELECT 1')).rejects.toThrow(/nome/);
    await expect(svc.save(f.userId, 'x'.repeat(101), 'SELECT 1')).rejects.toThrow(/troppo lungo/);
    await expect(svc.save(f.userId, 'cattiva', 'DELETE FROM account')).rejects.toThrow(/SELECT o WITH/);
  });

  it('eliminando l\'utente spariscono le sue query (CASCADE)', async () => {
    await svc.save(f.otherUserId, 'Sua', 'SELECT 1');
    await f.db.execute('DELETE FROM `user` WHERE `id` = ?', [f.otherUserId]);
    expect(await f.db.query('SELECT * FROM saved_query')).toEqual([]);
  });

  it('API: tutte le chiamate passano dall\'utente connesso', async () => {
    const api = createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:' });
    expect((await api.runAnalysisQuery('SELECT 7 AS n')).rows).toEqual([[7]]);
    const q = await api.saveQuery('Sette', 'SELECT 7');
    expect(await api.listSavedQueries()).toHaveLength(1);
    expect((await api.exportAnalysisCsv('SELECT 7 AS n')).count).toBe(1);
    expect((await api.getAnalysisSchema()).length).toBeGreaterThan(10);
    await api.deleteSavedQuery(q.id);
    expect(await api.listSavedQueries()).toEqual([]);
  });
});
