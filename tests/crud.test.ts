import { beforeEach, describe, expect, it } from 'vitest';
import { CrudRepository } from '../src/main/repositories/crudRepository';
import { DomainError } from '../src/main/errors';
import { createFixture, insertExpense, type Fixture } from './helpers';

let f: Fixture;
let crud: CrudRepository;

beforeEach(async () => {
  f = await createFixture();
  crud = new CrudRepository(f.db);
});

const validExpense = () => ({
  date: '2026-10-05', name: 'Cena', categoryID: f.catExtra, accountID: f.accountA, amount: 42.5, currency: 'EUR',
});

describe('create', () => {
  it('inserisce una spesa e applica i default', async () => {
    const row = await crud.create('expense', f.userId, validExpense());
    expect(row).toMatchObject({ name: 'Cena', amount: 42.5, userID: 3, isTaxDeductible: 0, description: null });
  });

  it('accetta numeri con la virgola e li arrotonda a 2 decimali', async () => {
    const row = await crud.create('expense', f.userId, { ...validExpense(), amount: '12,345' });
    expect(row.amount).toBe(12.35);
  });

  it('rifiuta i campi obbligatori mancanti', async () => {
    const { name: _n, ...incomplete } = validExpense();
    await expect(crud.create('expense', f.userId, incomplete)).rejects.toThrow(/Nome è obbligatorio/);
  });

  it('rifiuta date non valide', async () => {
    await expect(crud.create('expense', f.userId, { ...validExpense(), date: '2026-02-30' })).rejects.toThrow(/data non valida/);
    await expect(crud.create('expense', f.userId, { ...validExpense(), date: '05/10/2026' })).rejects.toThrow(/data non valida/);
  });

  it('rifiuta importi non numerici', async () => {
    await expect(crud.create('expense', f.userId, { ...validExpense(), amount: 'abc' })).rejects.toThrow(/numero non valido/);
  });

  it('rifiuta testi troppo lunghi', async () => {
    await expect(crud.create('expense', f.userId, { ...validExpense(), name: 'x'.repeat(101) })).rejects.toThrow(/massimo 100/);
  });

  it('rifiuta riferimenti inesistenti (categoria, conto, valuta)', async () => {
    await expect(crud.create('expense', f.userId, { ...validExpense(), categoryID: 9999 })).rejects.toThrow(/Categoria: valore inesistente/);
    await expect(crud.create('expense', f.userId, { ...validExpense(), accountID: 9999 })).rejects.toThrow(/Conto: valore inesistente/);
    await expect(crud.create('expense', f.userId, { ...validExpense(), currency: 'XXX' })).rejects.toThrow(/Valuta: valore inesistente/);
  });

  it('rifiuta un conto di un altro utente', async () => {
    await expect(crud.create('expense', f.userId, { ...validExpense(), accountID: f.otherAccount })).rejects.toThrow(/Conto: valore inesistente/);
  });

  it('errori di validazione sono DomainError con campo', async () => {
    const err = await crud.create('expense', f.userId, { ...validExpense(), amount: 'x' }).catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect(err).toMatchObject({ code: 'VALIDATION', field: 'amount' });
  });

  it('entrata: pagatore opzionale ma, se indicato, deve esistere ed essere dell\'utente', async () => {
    const base = { date: '2026-10-01', name: 'Stipendio', categoryID: f.catSalary, accountID: f.accountA, amount: 2000, currency: 'EUR' };
    expect((await crud.create('income', f.userId, base)).payerID).toBeNull();
    const payer = await crud.create('payer', f.userId, { name: 'Azienda SRL' });
    expect((await crud.create('income', f.userId, { ...base, payerID: payer.id })).payerID).toBe(payer.id);
    await expect(crud.create('income', f.userId, { ...base, payerID: 9999 })).rejects.toThrow(/Pagatore/);
  });

  it('trasferimento: conti diversi e importo positivo', async () => {
    const base = { date: '2026-10-01', fromAccountID: f.accountA, toAccountID: f.accountB, amount: 100, currency: 'EUR' };
    await expect(crud.create('accounttransfer', f.userId, { ...base, toAccountID: f.accountA })).rejects.toThrow(/diversi/);
    await expect(crud.create('accounttransfer', f.userId, { ...base, amount: 0 })).rejects.toThrow(/maggiore di zero/);
    expect(await crud.create('accounttransfer', f.userId, base)).toMatchObject({ amount: 100 });
  });

  it('categoria e gruppo (non per-utente) si creano senza userID', async () => {
    const group = await crud.create('categorygroup', f.userId, { name: 'Trasporti' });
    const cat = await crud.create('category', f.userId, { groupID: group.id, name: 'Benzina', priority: 1 });
    expect(cat).toMatchObject({ name: 'Benzina', priority: 1 });
    expect(cat).not.toHaveProperty('userID');
  });

  it('priorità categoria deve essere intera', async () => {
    await expect(crud.create('category', f.userId, { groupID: f.groupId, name: 'X', priority: 1.5 })).rejects.toThrow(/intero/);
  });
});

describe('list / get', () => {
  it('elenca solo i dati dell\'utente corrente, dal più recente', async () => {
    await insertExpense(f.db, f, { date: '2026-01-10', amount: 1, categoryID: f.catExtra, name: 'vecchia' });
    await insertExpense(f.db, f, { date: '2026-05-10', amount: 2, categoryID: f.catExtra, name: 'nuova' });
    await insertExpense(f.db, f, { date: '2026-05-11', amount: 3, categoryID: f.catExtra, userID: 4, accountID: f.otherAccount, name: 'altrui' });
    const rows = await crud.list('expense', f.userId);
    expect(rows.map((r) => r.name)).toEqual(['nuova', 'vecchia']);
  });

  it('filtra per mese, anno e tutto', async () => {
    await insertExpense(f.db, f, { date: '2026-10-31', amount: 1, categoryID: f.catExtra, name: 'ott' });
    await insertExpense(f.db, f, { date: '2026-11-01', amount: 1, categoryID: f.catExtra, name: 'nov' });
    await insertExpense(f.db, f, { date: '2025-12-31', amount: 1, categoryID: f.catExtra, name: 'prec' });
    const names = async (p: Parameters<typeof crud.list>[2]) => (await crud.list('expense', f.userId, p)).map((r) => r.name).sort();
    expect(await names({ filter: 'month', month: 10, year: 2026 })).toEqual(['ott']);
    expect(await names({ filter: 'month', month: 11, year: 2026 })).toEqual(['nov']);
    expect(await names({ filter: 'year', month: 1, year: 2026 })).toEqual(['nov', 'ott']);
    expect(await names({ filter: 'all', month: 1, year: 2026 })).toEqual(['nov', 'ott', 'prec']);
  });

  it('get non restituisce dati di altri utenti', async () => {
    const other = await insertExpense(f.db, f, { date: '2026-05-11', amount: 3, categoryID: f.catExtra, userID: 4, accountID: f.otherAccount });
    expect(await crud.get('expense', f.userId, other.lastInsertId)).toBeUndefined();
    expect(await crud.get('expense', f.otherUserId, other.lastInsertId)).toBeDefined();
  });

  it('i conti sono per-utente', async () => {
    const mine = await crud.list('account', f.userId);
    expect(mine.map((r) => r.name)).toEqual(['Conto A', 'Conto B']);
  });
});

describe('update', () => {
  it('modifica i campi indicati e aggiorna modifiedAt', async () => {
    const created = await crud.create('expense', f.userId, validExpense());
    await f.db.execute("UPDATE `expense` SET `modifiedAt` = '2000-01-01 00:00:00' WHERE `id` = ?", [created.id as number]);
    const updated = await crud.update('expense', f.userId, created.id as number, { amount: 50, name: 'Cena fuori' });
    expect(updated).toMatchObject({ amount: 50, name: 'Cena fuori', categoryID: f.catExtra });
    expect(updated.modifiedAt).not.toBe('2000-01-01 00:00:00');
  });

  it('applica la stessa validazione della creazione', async () => {
    const created = await crud.create('expense', f.userId, validExpense());
    await expect(crud.update('expense', f.userId, created.id as number, { amount: 'boh' })).rejects.toThrow(/numero non valido/);
    await expect(crud.update('expense', f.userId, created.id as number, { name: '' })).rejects.toThrow(/obbligatorio/);
  });

  it('permette di svuotare un campo facoltativo', async () => {
    const created = await crud.create('expense', f.userId, { ...validExpense(), tags: 'a,b' });
    const updated = await crud.update('expense', f.userId, created.id as number, { tags: '' });
    expect(updated.tags).toBeNull();
  });

  it('trasferimento: la regola dei conti diversi vale anche in modifica', async () => {
    const t = await crud.create('accounttransfer', f.userId, { date: '2026-10-01', fromAccountID: f.accountA, toAccountID: f.accountB, amount: 10, currency: 'EUR' });
    await expect(crud.update('accounttransfer', f.userId, t.id as number, { toAccountID: f.accountA })).rejects.toThrow(/diversi/);
  });

  it('non tocca i dati di un altro utente', async () => {
    const other = await insertExpense(f.db, f, { date: '2026-05-11', amount: 3, categoryID: f.catExtra, userID: 4, accountID: f.otherAccount });
    await expect(crud.update('expense', f.userId, other.lastInsertId, { amount: 999 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await crud.get('expense', f.otherUserId, other.lastInsertId))?.amount).toBe(3);
  });

  it('id inesistente -> NOT_FOUND', async () => {
    await expect(crud.update('expense', f.userId, 9999, { amount: 1 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('delete', () => {
  it('elimina una spesa', async () => {
    const created = await crud.create('expense', f.userId, validExpense());
    await crud.delete('expense', f.userId, created.id as number);
    expect(await crud.get('expense', f.userId, created.id as number)).toBeUndefined();
  });

  it('non elimina dati di un altro utente', async () => {
    const other = await insertExpense(f.db, f, { date: '2026-05-11', amount: 3, categoryID: f.catExtra, userID: 4, accountID: f.otherAccount });
    await expect(crud.delete('expense', f.userId, other.lastInsertId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await crud.get('expense', f.otherUserId, other.lastInsertId)).toBeDefined();
  });

  it('un conto usato da movimenti non si elimina (IN_USE)', async () => {
    await crud.create('expense', f.userId, validExpense());
    await expect(crud.delete('account', f.userId, f.accountA)).rejects.toMatchObject({ code: 'IN_USE' });
    expect(await crud.get('account', f.userId, f.accountA)).toBeDefined();
  });

  it('una categoria usata non si elimina (IN_USE) e un conto libero sì', async () => {
    await crud.create('expense', f.userId, validExpense());
    await expect(crud.delete('category', f.userId, f.catExtra)).rejects.toMatchObject({ code: 'IN_USE' });
    await crud.delete('account', f.userId, f.accountB);
    expect(await crud.get('account', f.userId, f.accountB)).toBeUndefined();
  });

  it('un gruppo con categorie in uso non si elimina e non perde le categorie', async () => {
    await crud.create('expense', f.userId, validExpense());
    await expect(crud.delete('categorygroup', f.userId, f.groupId)).rejects.toMatchObject({ code: 'IN_USE' });
    expect(await crud.get('category', f.userId, f.catExtra)).toBeDefined();
  });

  it('id inesistente -> NOT_FOUND', async () => {
    await expect(crud.delete('expense', f.userId, 9999)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('categorie adatte al form (F17)', () => {
  // Gruppi tipizzati: Entrata, Spesa, Risparmio, Investimento e uno Generico
  let groups: Record<string, number>;
  let cats: Record<string, number>;
  beforeEach(async () => {
    groups = {};
    cats = {};
    for (const [type, name] of [['INCOME', 'In'], ['EXPENSE', 'Out'], ['SAVING', 'Sav'], ['INVESTMENT', 'Inv'], ['ANY', 'Any']] as const) {
      groups[type] = (await f.db.execute('INSERT INTO `categorygroup` (`name`,`type`) VALUES (?,?)', [name, type])).lastInsertId;
      cats[type] = (await f.db.execute('INSERT INTO `category` (`groupID`,`name`) VALUES (?,?)', [groups[type], `cat-${type}`])).lastInsertId;
    }
  });
  const base = () => ({ date: '2026-10-05', name: 'X', accountID: f.accountA, amount: 1, currency: 'EUR' });

  it('spesa: solo categorie di gruppi Spesa o Generici', async () => {
    await crud.create('expense', f.userId, { ...base(), categoryID: cats.EXPENSE });
    await crud.create('expense', f.userId, { ...base(), categoryID: cats.ANY });
    await expect(crud.create('expense', f.userId, { ...base(), categoryID: cats.INCOME })).rejects.toThrow(/non adatta a spese.*«Entrata»/);
    await expect(crud.create('expense', f.userId, { ...base(), categoryID: cats.SAVING })).rejects.toMatchObject({ code: 'VALIDATION', field: 'categoryID' });
  });

  it('entrata, risparmio e investimento accettano solo il proprio tipo', async () => {
    await crud.create('income', f.userId, { ...base(), categoryID: cats.INCOME });
    await expect(crud.create('income', f.userId, { ...base(), categoryID: cats.EXPENSE })).rejects.toThrow(/non adatta a entrate/);
    await crud.create('saving', f.userId, { ...base(), categoryID: cats.SAVING });
    await expect(crud.create('saving', f.userId, { ...base(), categoryID: cats.INVESTMENT })).rejects.toThrow(/non adatta a risparmi/);
    await crud.create('investment', f.userId, { ...base(), categoryID: cats.INVESTMENT, investedAmount: 10 });
    await expect(crud.create('investment', f.userId, { ...base(), categoryID: cats.INCOME, investedAmount: 10 })).rejects.toThrow(/non adatta a investimenti/);
  });

  it('in modifica il controllo scatta solo se la categoria CAMBIA', async () => {
    // record "storico" con una categoria di tipo diverso (come nei dati importati)
    const legacy = await insertExpense(f.db, f, { date: '2026-10-01', amount: 5, categoryID: cats.INCOME, name: 'storica' });
    const id = legacy.lastInsertId;
    // il form invia anche la categoria invariata: deve poter salvare altre modifiche
    const ok = await crud.update('expense', f.userId, id, { categoryID: cats.INCOME, name: 'rinominata', amount: 7 });
    expect(ok).toMatchObject({ name: 'rinominata', amount: 7, categoryID: cats.INCOME });
    // cambiare verso un'altra categoria sbagliata no, verso una giusta sì
    await expect(crud.update('expense', f.userId, id, { categoryID: cats.SAVING })).rejects.toThrow(/non adatta/);
    expect((await crud.update('expense', f.userId, id, { categoryID: cats.EXPENSE })).categoryID).toBe(cats.EXPENSE);
  });

  it('il tipo del gruppo si imposta in creazione e modifica; valori non ammessi rifiutati', async () => {
    const g = await crud.create('categorygroup', f.userId, { name: 'Nuovo', type: 'EXPENSE' });
    expect(g.type).toBe('EXPENSE');
    expect((await crud.create('categorygroup', f.userId, { name: 'Senza tipo' })).type).toBe('ANY');
    expect((await crud.update('categorygroup', f.userId, g.id as number, { type: 'SAVING' })).type).toBe('SAVING');
    await expect(crud.create('categorygroup', f.userId, { name: 'Boh', type: 'BOH' })).rejects.toThrow(/Tipo: valore non ammesso/);
  });
});


describe('colore dei gruppi e ordine per id (F27)', () => {
  it('il colore del gruppo deve essere nel formato #RRGGBB', async () => {
    const ok = await crud.create('categorygroup', f.userId, { name: 'Colorato', color: '#112233' });
    expect(ok.color).toBe('#112233');
    expect((await crud.create('categorygroup', f.userId, { name: 'Maiuscolo', color: '#AABBCC' })).color).toBe('#AABBCC');
    for (const bad of ['rosso', '112233', '#12345', '#1234567', '#GG0000', 'red']) {
      await expect(crud.create('categorygroup', f.userId, { name: 'X', color: bad }), bad).rejects.toMatchObject({ code: 'VALIDATION', field: 'color', message: expect.stringContaining('#RRGGBB') });
    }
    expect((await crud.create('categorygroup', f.userId, { name: 'Senza colore' })).color).toBeNull();
    await expect(crud.update('categorygroup', f.userId, ok.id as number, { color: 'blu' })).rejects.toMatchObject({ field: 'color' });
    expect((await crud.update('categorygroup', f.userId, ok.id as number, { color: '#445566' })).color).toBe('#445566');
  });

  it('categorie e gruppi si elencano per id (ordine originale), non per nome', async () => {
    const g2 = await crud.create('categorygroup', f.userId, { name: 'Zeta' });
    const g3 = await crud.create('categorygroup', f.userId, { name: 'Alfa' });
    const c1 = await crud.create('category', f.userId, { groupID: g3.id, name: 'Zebra' });
    const c2 = await crud.create('category', f.userId, { groupID: g2.id, name: 'Anguria' });
    const cats = (await crud.list('category', f.userId)).map((c) => c.id);
    expect(cats.indexOf(c1.id)).toBeLessThan(cats.indexOf(c2.id)); // creata prima -> prima, anche se il nome viene dopo
    expect(cats).toEqual([...cats].sort((a, b) => (a as number) - (b as number)));
    const groups = (await crud.list('categorygroup', f.userId)).map((g) => g.id);
    expect(groups).toEqual([...groups].sort((a, b) => (a as number) - (b as number)));
    expect(groups.indexOf(g2.id)).toBeLessThan(groups.indexOf(g3.id)); // «Zeta» prima di «Alfa»
  });
});
