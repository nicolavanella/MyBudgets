import { beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { ColumnPreferences } from '../src/main/services/columnPreferences';
import { FixedUserContext } from '../src/main/userContext';
import { createFixture, type Fixture } from './helpers';

let f: Fixture;
let prefs: ColumnPreferences;
beforeEach(async () => { f = await createFixture(); prefs = new ColumnPreferences(f.db); });

describe('colonne visibili per sezione (F35)', () => {
  it('senza scelte salvate il risultato è null (valgono i predefiniti)', async () => {
    expect(await prefs.get(f.userId, 'income')).toBeNull();
  });

  it('salva e rilegge le colonne nascoste, senza doppioni; si aggiorna senza creare righe in più', async () => {
    await prefs.save(f.userId, 'income', ['notes', 'tags', 'notes']);
    expect(await prefs.get(f.userId, 'income')).toEqual(['notes', 'tags']);
    await prefs.save(f.userId, 'income', ['source']);
    expect(await prefs.get(f.userId, 'income')).toEqual(['source']);
    expect(await f.db.query("SELECT key FROM app_settings WHERE key LIKE 'columns:%'")).toHaveLength(1);
  });

  it('l\'elenco vuoto è una scelta valida (mostra tutto) e null ripristina i predefiniti', async () => {
    await prefs.save(f.userId, 'expense', []);
    expect(await prefs.get(f.userId, 'expense')).toEqual([]);
    await prefs.save(f.userId, 'expense', null);
    expect(await prefs.get(f.userId, 'expense')).toBeNull();
  });

  it('ogni utente e ogni sezione hanno la propria scelta', async () => {
    await prefs.save(f.userId, 'etf', ['positions.tags']);
    await prefs.save(f.otherUserId, 'etf', ['operations.fee']);
    await prefs.save(f.userId, 'crypto', ['positions.platform']);
    expect(await prefs.get(f.userId, 'etf')).toEqual(['positions.tags']);
    expect(await prefs.get(f.otherUserId, 'etf')).toEqual(['operations.fee']);
    expect(await prefs.get(f.userId, 'crypto')).toEqual(['positions.platform']);
  });

  it('rifiuta sezioni e chiavi non valide; un valore rovinato torna ai predefiniti', async () => {
    await expect(prefs.save(f.userId, 'segreto', [])).rejects.toThrow(/Sezione non valida/);
    await expect(prefs.get(f.userId, 'x')).rejects.toThrow(/Sezione non valida/);
    await expect(prefs.save(f.userId, 'income', ['a b'])).rejects.toThrow(/Colonne non valide/);
    await expect(prefs.save(f.userId, 'income', [1 as never])).rejects.toThrow(/Colonne non valide/);
    await f.db.execute("INSERT INTO app_settings (key, value) VALUES (?, ?)", [`columns:${f.userId}:saving`, '{non json']);
    expect(await prefs.get(f.userId, 'saving')).toBeNull();
  });

  it('API: passa dall\'utente connesso', async () => {
    const api = createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:' });
    await api.saveColumnPreferences('investment', ['description']);
    expect(await api.getColumnPreferences('investment')).toEqual({ hidden: ['description'], defaults: [], custom: true });
    await api.saveColumnPreferences('investment', null);
    expect(await api.getColumnPreferences('investment')).toEqual({ hidden: [], defaults: [], custom: false });
    expect(await api.getColumnPreferences('income')).toEqual({ hidden: ['notes', 'tags'], defaults: ['notes', 'tags'], custom: false });
  });
});
