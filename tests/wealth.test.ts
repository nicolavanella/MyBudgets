import { beforeEach, describe, expect, it } from 'vitest';
import { WealthRepository } from '../src/main/repositories/wealthRepository';
import { createFixture, type Fixture } from './helpers';

let f: Fixture;
let wealth: WealthRepository;
beforeEach(async () => {
  f = await createFixture();
  wealth = new WealthRepository(f.db);
});

describe('patrimonio (F8)', () => {
  it('primo salvataggio: importo = minimo = massimo', async () => {
    const row = await wealth.saveSnapshot(f.userId, 2026, 1000);
    expect(row).toMatchObject({ year: 2026, amount: 1000, min_amount: 1000, max_amount: 1000 });
  });
  it('salvataggi successivi aggiornano importo e tengono min/max storici', async () => {
    await wealth.saveSnapshot(f.userId, 2026, 1000);
    await wealth.saveSnapshot(f.userId, 2026, 1500);
    const row = await wealth.saveSnapshot(f.userId, 2026, 1200);
    expect(row).toMatchObject({ amount: 1200, min_amount: 1000, max_amount: 1500 });
  });
  it('elenca per anno decrescente e solo dell\'utente', async () => {
    await wealth.saveSnapshot(f.userId, 2025, 10);
    await wealth.saveSnapshot(f.userId, 2026, 20);
    await wealth.saveSnapshot(f.otherUserId, 2026, 999);
    expect((await wealth.list(f.userId)).map((r) => r.year)).toEqual([2026, 2025]);
  });
  it('modifica manuale (F10) con controllo min <= max', async () => {
    await wealth.saveSnapshot(f.userId, 2026, 1000);
    const row = await wealth.update(f.userId, 2026, { amount: 900, min_amount: 800, moved_money: 50 });
    expect(row).toMatchObject({ amount: 900, min_amount: 800, max_amount: 1000, moved_money: 50 });
    await expect(wealth.update(f.userId, 2026, { min_amount: 5000 })).rejects.toThrow(/minimo/i);
  });
  it('cancellazione (F10)', async () => {
    await wealth.saveSnapshot(f.userId, 2026, 1000);
    await wealth.delete(f.userId, 2026);
    expect(await wealth.get(f.userId, 2026)).toBeUndefined();
    await expect(wealth.delete(f.userId, 2026)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('non modifica né elimina dati di altri utenti', async () => {
    await wealth.saveSnapshot(f.otherUserId, 2026, 1000);
    await expect(wealth.update(f.userId, 2026, { amount: 1 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(wealth.delete(f.userId, 2026)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('valida anno e importo', async () => {
    await expect(wealth.saveSnapshot(f.userId, 26, 1)).rejects.toThrow(/Anno/);
    await expect(wealth.saveSnapshot(f.userId, 2026, Number.NaN)).rejects.toThrow(/numero/);
  });
});
