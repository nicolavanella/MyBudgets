import { beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { ColumnPreferences } from '../src/main/services/columnPreferences';
import { AppSettingsService, CurrencyService } from '../src/main/services/registryTables';
import { FixedUserContext } from '../src/main/userContext';
import { createFixture, type Fixture } from './helpers';

let f: Fixture;
beforeEach(async () => { f = await createFixture(); });

describe('Anagrafica valute (F41)', () => {
  let svc: CurrencyService;
  beforeEach(() => { svc = new CurrencyService(f.db, () => new Date('2026-12-13T10:00:00Z')); });

  it('elenca le valute con il numero di voci che le usano', async () => {
    const list = await svc.list();
    expect(list.map((c) => c.code)).toEqual(expect.arrayContaining(['EUR', 'USD', 'GBP', 'CHF']));
    expect(list.find((c) => c.code === 'EUR')!.inUse).toBeGreaterThan(0); // i conti della fixture sono in euro
    expect(list.find((c) => c.code === 'GBP')!.inUse).toBe(0);
  });

  it('crea una valuta: codice in maiuscolo, nome e simbolo puliti', async () => {
    expect(await svc.create({ code: ' jpy ', name: ' Yen giapponese ', symbol: '¥' })).toEqual({ code: 'JPY', name: 'Yen giapponese', symbol: '¥', inUse: 0 });
    expect(await f.db.queryOne("SELECT name, symbol, createdAt FROM currency WHERE code = 'JPY'")).toMatchObject({ name: 'Yen giapponese', symbol: '¥' });
  });

  it.each([
    [{ code: 'EU', name: 'x' }, /3 lettere/],
    [{ code: 'EURO', name: 'x' }, /3 lettere/],
    [{ code: 'E1R', name: 'x' }, /3 lettere/],
    [{ code: 'EUR', name: 'Duplicato' }, /esiste già/],
    [{ code: 'JPY', name: ' ' }, /Nome è obbligatorio/],
    [{ code: 'JPY', name: 'x'.repeat(51) }, /massimo 50/],
    [{ code: 'JPY', name: 'Yen', symbol: 'x'.repeat(11) }, /massimo 10/],
  ])('rifiuta %j', async (input, message) => {
    await expect(svc.create(input as never)).rejects.toThrow(message);
  });

  it('modifica nome e simbolo; il codice non cambia; valuta inesistente rifiutata', async () => {
    expect(await svc.update('GBP', { name: 'Sterlina', symbol: '£' })).toMatchObject({ code: 'GBP', name: 'Sterlina' });
    expect(await f.db.queryOne("SELECT name FROM currency WHERE code = 'GBP'")).toEqual({ name: 'Sterlina' });
    await expect(svc.update('XXX', { name: 'Boh' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.update('GBP', { name: '' })).rejects.toThrow(/obbligatorio/);
  });

  it('elimina una valuta non usata; una valuta in uso no, con il numero di voci', async () => {
    await svc.delete('CHF');
    expect(await f.db.query("SELECT * FROM currency WHERE code = 'CHF'")).toEqual([]);
    await expect(svc.delete('EUR')).rejects.toThrow(/EUR è usata da \d+ voc/);
    await expect(svc.delete('CHF')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await f.db.query("SELECT * FROM currency WHERE code = 'EUR'")).toHaveLength(1);
  });

  it('una valuta usata solo da una spesa di un altro utente non si elimina', async () => {
    await f.db.execute("INSERT INTO `expense` (`userID`,`categoryID`,`accountID`,`name`,`date`,`amount`,`currency`) VALUES (?,?,?,?,?,?,?)", [f.otherUserId, f.catExtra, f.otherAccount, 'x', '2026-01-01', 1, 'GBP']);
    await expect(svc.delete('GBP')).rejects.toThrow(/usata da 1 voce/);
  });

  it('i lookups (menu valuta) riflettono le modifiche', async () => {
    await svc.create({ code: 'JPY', name: 'Yen', symbol: '¥' });
    const api = createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:' });
    expect((await api.getLookups()).currencies.map((c) => c.code)).toContain('JPY');
  });
});

describe('Tabella app_settings in Anagrafiche (F41)', () => {
  let svc: AppSettingsService;
  beforeEach(() => { svc = new AppSettingsService(f.db, () => new Date('2026-12-13T10:00:00Z')); });

  it('elenca le righe ordinate per chiave, compresi i predefiniti delle colonne', async () => {
    const keys = (await svc.list()).map((r) => r.key);
    expect(keys).toEqual([...keys].sort());
    expect(keys).toEqual(expect.arrayContaining(['columns.default:income', 'columns.default:account', 'columns.default:crypto']));
  });

  it('modifica il valore di una riga esistente; non ne crea di nuove', async () => {
    await f.db.execute("INSERT INTO app_settings (key, value) VALUES ('backup.folder', '/tmp/a')");
    expect(await svc.update('backup.folder', '/tmp/b')).toMatchObject({ key: 'backup.folder', value: '/tmp/b', updatedAt: '2026-12-13 10:00:00' });
    expect(await f.db.queryOne("SELECT value FROM app_settings WHERE key = 'backup.folder'")).toEqual({ value: '/tmp/b' });
    await expect(svc.update('non.esiste', 'x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await f.db.query("SELECT * FROM app_settings WHERE key = 'non.esiste'")).toEqual([]);
  });

  it('le colonne nascoste devono essere un elenco JSON di chiavi valide (e si ripuliscono i doppioni)', async () => {
    expect((await svc.update('columns.default:income', '["notes","tags","notes"]')).value).toBe('["notes","tags"]');
    await expect(svc.update('columns.default:income', 'notes,tags')).rejects.toThrow(/elenco JSON/);
    await expect(svc.update('columns.default:income', '{"a":1}')).rejects.toThrow(/non valide/);
    await expect(svc.update('columns.default:income', '["a b"]')).rejects.toThrow(/non valide/);
    await expect(svc.update('columns.default:income', '[1]')).rejects.toThrow(/non valide/);
    await expect(svc.update('columns.default:income', 'x'.repeat(20_001))).rejects.toThrow(/troppo lungo/);
    await expect(svc.update('columns.default:income', 5 as never)).rejects.toThrow(/non valido/);
    expect(await f.db.queryOne("SELECT value FROM app_settings WHERE key = 'columns.default:income'")).toEqual({ value: '["notes","tags"]' });
  });

  it('elimina una riga; una riga inesistente è un errore', async () => {
    await svc.delete('columns.default:crypto');
    expect(await f.db.query("SELECT * FROM app_settings WHERE key = 'columns.default:crypto'")).toEqual([]);
    await expect(svc.delete('columns.default:crypto')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('via API è riservata agli amministratori; le valute no', async () => {
    await f.db.execute("UPDATE `user` SET `role` = 'admin' WHERE `id` = ?", [f.userId]);
    await f.db.execute("UPDATE `user` SET `role` = 'user' WHERE `id` = ?", [f.otherUserId]);
    const admin = createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:' });
    expect((await admin.listAppSettings()).length).toBeGreaterThan(0);
    expect(await admin.listCurrencies()).not.toHaveLength(0);
    const other = createApi({ db: f.db, userContext: new FixedUserContext(f.otherUserId), appVersion: 't', dbPath: ':memory:' });
    await expect(other.listAppSettings()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(other.updateAppSetting('columns.default:income', '[]')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(other.deleteAppSetting('columns.default:income')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await other.listCurrencies()).not.toHaveLength(0);
  });
});

describe('Colonne nascoste di default in app_settings (F42)', () => {
  let prefs: ColumnPreferences;
  beforeEach(() => { prefs = new ColumnPreferences(f.db); });

  it('i predefiniti sono nel database: Entrate nascondono Note e Tag, le altre sezioni niente', async () => {
    expect(await prefs.getDefaults('income')).toEqual(['notes', 'tags']);
    for (const s of ['expense', 'saving', 'investment', 'etf', 'crypto', 'account']) expect(await prefs.getDefaults(s), s).toEqual([]);
  });

  it('chi non ha scelto usa i predefiniti; chi ha scelto la propria; «ripristina» torna ai predefiniti', async () => {
    expect(await prefs.getEffective(f.userId, 'income')).toEqual({ hidden: ['notes', 'tags'], defaults: ['notes', 'tags'], custom: false });
    await prefs.save(f.userId, 'income', ['name2']);
    expect(await prefs.getEffective(f.userId, 'income')).toEqual({ hidden: ['name2'], defaults: ['notes', 'tags'], custom: true });
    expect(await prefs.getEffective(f.otherUserId, 'income')).toMatchObject({ custom: false });
    await prefs.save(f.userId, 'income', null);
    expect((await prefs.getEffective(f.userId, 'income')).hidden).toEqual(['notes', 'tags']);
  });

  it('cambiare il predefinito in Anagrafiche cambia chi non ha scelto, non chi ha già scelto', async () => {
    const settings = new AppSettingsService(f.db);
    await prefs.save(f.userId, 'expense', ['tags']);
    await settings.update('columns.default:expense', '["description"]');
    await settings.update('columns.default:crypto', '["positions.platform"]');
    expect((await prefs.getEffective(f.userId, 'expense')).hidden).toEqual(['tags']);
    expect((await prefs.getEffective(f.otherUserId, 'expense')).hidden).toEqual(['description']);
    expect((await prefs.getEffective(f.otherUserId, 'crypto')).hidden).toEqual(['positions.platform']);
  });

  it('riga assente o rovinata = nessuna colonna nascosta; la sezione «account» è valida; sezioni sconosciute rifiutate', async () => {
    await f.db.execute("DELETE FROM app_settings WHERE key = 'columns.default:saving'");
    await f.db.execute("UPDATE app_settings SET value = 'rotto' WHERE key = 'columns.default:etf'");
    expect(await prefs.getDefaults('saving')).toEqual([]);
    expect(await prefs.getDefaults('etf')).toEqual([]);
    await prefs.save(f.userId, 'account', ['types']);
    expect(await prefs.get(f.userId, 'account')).toEqual(['types']);
    await expect(prefs.getDefaults('segreto')).rejects.toThrow(/Sezione non valida/);
  });
});
