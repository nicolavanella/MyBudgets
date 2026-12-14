import { beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { dateForms, etfRowMatches, filterEntityRows, isSearchable, normalizeText, parseSearchTerms, rowMatches } from '../src/main/repositories/search';
import type { ApiContract } from '../src/shared/api';
import type { Period } from '../src/shared/types';
import { createFixture, type Fixture } from './helpers';

describe('funzioni di ricerca (F26)', () => {
  it('normalizzazione: ignora maiuscole e accenti', () => {
    expect(normalizeText('  CAFFÈ  Crème ')).toBe('caffe creme');
    expect(normalizeText(null)).toBe('');
    expect(normalizeText(12.5)).toBe('12.5');
  });

  it('parole da cercare: divise per spazi, normalizzate, vuote ignorate, lunghezza limitata', () => {
    expect(parseSearchTerms('  Caffè   al BAR ')).toEqual(['caffe', 'al', 'bar']);
    expect(parseSearchTerms('')).toEqual([]);
    expect(parseSearchTerms('   ')).toEqual([]);
    expect(parseSearchTerms(undefined)).toEqual([]);
    expect(parseSearchTerms(42)).toEqual([]);
    expect(parseSearchTerms('a'.repeat(500))[0]).toHaveLength(200);
  });

  it('forme di data: ISO, GG/MM/AAAA e G/M/AAAA', () => {
    expect(dateForms('2026-03-05')).toEqual(['2026-03-05', '05/03/2026', '5/3/2026']);
    expect(dateForms('2026-11-20 10:00:00')).toContain('20/11/2026');
    expect(dateForms(null)).toEqual([]);
    expect(dateForms('boh')).toEqual([]);
  });

  it('tutte le parole devono comparire, anche in campi diversi; una sola parola assente esclude la riga', () => {
    const r = { name: 'Caffè al bar', description: 'colazione', tags: 'mattina', categoryName: 'Svago', accountName: 'Conto A', date: '2026-10-05' };
    expect(rowMatches(r, parseSearchTerms('caffe svago'))).toBe(true); // nome + categoria
    expect(rowMatches(r, parseSearchTerms('colazione conto 10/2026'))).toBe(true); // descrizione + conto + data
    expect(rowMatches(r, parseSearchTerms('caffe pizzeria'))).toBe(false);
    expect(rowMatches(r, [])).toBe(true);
  });

  it('campi mancanti non causano errori né falsi positivi', () => {
    expect(rowMatches({ name: 'Solo nome' }, parseSearchTerms('nome'))).toBe(true);
    expect(rowMatches({ name: 'Solo nome' }, parseSearchTerms('undefined'))).toBe(false);
    expect(rowMatches({}, parseSearchTerms('x'))).toBe(false);
  });

  it('sono ricercabili Spese, Entrate, Risparmi, Investimenti e Conti', () => {
    for (const k of ['expense', 'income', 'saving', 'investment', 'account'] as const) expect(isSearchable(k)).toBe(true);
    for (const k of ['accounttransfer', 'payer', 'category', 'categorygroup'] as const) expect(isSearchable(k)).toBe(false);
    const rows = [{ id: 1, name: 'x' }];
    expect(filterEntityRows('payer', rows, { accounts: [], categories: [], categoryGroups: [], payers: [], currencies: [] }, ['zzz'])).toBe(rows);
  });

  it('Conti: nome, descrizione, banca, IBAN, BIC/SWIFT e valuta, senza maiuscole né accenti', () => {
    const none = { accounts: [], categories: [], categoryGroups: [], payers: [], currencies: [] };
    const rows = [
      { id: 1, name: 'Conto Corrente', description: 'Stipendio', bank: 'Banca Più', iban: 'IT60X0542811101000000123456', BIC_SWIFT: 'BCITITMM', currency: 'EUR' },
      { id: 2, name: 'Carta', description: null, bank: null, iban: null, BIC_SWIFT: null, currency: 'USD' },
    ];
    const ids = (text: string) => filterEntityRows('account', rows, none, parseSearchTerms(text)).map((r) => r.id);
    expect(ids('corrente')).toEqual([1]);
    expect(ids('stipendio')).toEqual([1]);
    expect(ids('piu')).toEqual([1]);
    expect(ids('it60x')).toEqual([1]);
    expect(ids('bcitit')).toEqual([1]);
    expect(ids('usd')).toEqual([2]);
    expect(ids('conto stipendio')).toEqual([1]); // tutte le parole, anche in campi diversi
    expect(ids('zzz')).toEqual([]);
    expect(ids('')).toEqual([1, 2]);
  });
});

describe('ricerca nelle operazioni ETF (F29)', () => {
  const op = { titolo: 'iShares Core MSCI World', isin: 'IE00B4L5Y983', broker: 'DEGIRO', tags: 'pensione, lungo', operazione: 'ACQUISTO', data_operazione: '2026-03-05' };
  const match = (text: string) => etfRowMatches(op, parseSearchTerms(text));

  it('trova per strumento, ISIN, broker, tag, tipo di operazione e data, senza maiuscole né accenti', () => {
    for (const t of ['ishares', 'MSCI', 'ie00b4', 'degiro', 'pensione', 'LUNGO', 'acquisto', '05/03/2026', '5/3/2026', '03/2026', '2026-03']) expect(match(t), t).toBe(true);
    for (const t of ['vendita', 'directa', 'ie00bk', '06/03/2026', 'xyz']) expect(match(t), t).toBe(false);
  });

  it('più parole: tutte devono comparire', () => {
    expect(match('world degiro pensione')).toBe(true);
    expect(match('world directa')).toBe(false);
    expect(etfRowMatches(op, [])).toBe(true);
  });

  it('campi mancanti non danno errori', () => {
    expect(etfRowMatches({ titolo: 'Solo nome' }, parseSearchTerms('nome'))).toBe(true);
    expect(etfRowMatches({}, parseSearchTerms('x'))).toBe(false);
  });
});

describe('ricerca nelle pagine (F26)', () => {
  let f: Fixture;
  let api: ApiContract;
  const ALL: Period = { filter: 'all', month: 1, year: 2026 };
  const OCT: Period = { filter: 'month', month: 10, year: 2026 };
  const names = async (key: 'expense' | 'income' | 'saving' | 'investment', search?: string, period?: Period) =>
    (await api.listEntities(key, period, search)).map((r) => r.name).sort();

  beforeEach(async () => {
    f = await createFixture();
    api = createApi({ db: f.db, userContext: { getCurrentUserId: () => f.userId }, appVersion: '0', dbPath: '', now: () => new Date(2026, 10, 12) });
    const expense = (name: string, desc: string | null, cat: number, acc: number, date: string, amount: number, tags: string | null) =>
      f.db.execute(
        'INSERT INTO `expense` (`userID`,`categoryID`,`accountID`,`name`,`description`,`date`,`amount`,`currency`,`tags`) VALUES (?,?,?,?,?,?,?,?,?)',
        [3, cat, acc, name, desc, date, amount, 'EUR', tags],
      );
    await expense('Caffè al bar', 'colazione', f.catExtra, f.accountA, '2026-10-05', 3, 'bar,mattina');
    await expense('Affitto ottobre', null, f.catEssential, f.accountA, '2026-10-01', 600, null);
    await expense('Cena fuori', 'pizzeria con amici', f.catExtra, f.accountB, '2026-11-20', 40, 'amici');
    const income = (name: string, desc: string | null, acc: number, date: string, amount: number, tags: string | null) =>
      f.db.execute(
        'INSERT INTO `income` (`userID`,`accountID`,`categoryID`,`name`,`description`,`date`,`amount`,`currency`,`tags`) VALUES (?,?,?,?,?,?,?,?,?)',
        [3, acc, f.catSalary, name, desc, date, amount, 'EUR', tags],
      );
    await income('Stipendio ottobre', null, f.accountA, '2026-10-27', 2000, 'lavoro');
    await income('Rimborso', 'caffè offerto', f.accountB, '2025-03-02', 10, null);
    // nomi dei conti univoci: con più parole in AND, «conto b» troverebbe quasi tutto (la «b» è in «ottobre», «bar»…)
    await f.db.execute("UPDATE `account` SET `name` = 'Carta prepagata' WHERE `id` = ?", [f.accountB]);
    await f.db.execute(
      'INSERT INTO `saving` (`userID`,`accountID`,`categoryID`,`name`,`description`,`date`,`currentAmount`,`currency`) VALUES (3,?,?,?,?,?,?,?)',
      [f.accountA, f.catExtra, 'Fondo emergenza', 'accantonamento', '2026-10-10', 400, 'EUR'],
    );
    await f.db.execute(
      'INSERT INTO `investment` (`userID`,`accountID`,`categoryID`,`name`,`description`,`investedAmount`,`currency`,`startDate`) VALUES (3,?,?,?,?,?,?,?)',
      [f.accountB, f.catExtra, 'ETF Mondo', 'azionario globale', 1000, 'EUR', '2026-09-15'],
    );
  });

  it('senza testo (vuoto, spazi, assente) restituisce tutte le righe', async () => {
    expect(await names('expense')).toHaveLength(3);
    expect(await names('expense', '')).toHaveLength(3);
    expect(await names('expense', '   ')).toHaveLength(3);
  });

  it('cerca nel nome ignorando maiuscole e accenti', async () => {
    expect(await names('expense', 'caffe')).toEqual(['Caffè al bar']);
    expect(await names('expense', 'CAFFÈ')).toEqual(['Caffè al bar']);
    expect(await names('expense', 'affit')).toEqual(['Affitto ottobre']);
  });

  it('cerca in descrizione, categoria, conto e tag', async () => {
    expect(await names('expense', 'pizzeria')).toEqual(['Cena fuori']); // descrizione
    expect(await names('expense', 'svago')).toEqual(['Caffè al bar', 'Cena fuori']); // categoria
    expect(await names('expense', 'prepagata')).toEqual(['Cena fuori']); // conto
    expect(await names('expense', 'conto')).toEqual(['Affitto ottobre', 'Caffè al bar']); // «Conto A»
    expect(await names('expense', 'mattina')).toEqual(['Caffè al bar']); // tag
    expect(await names('income', 'lavoro')).toEqual(['Stipendio ottobre']); // tag delle entrate
  });

  it('cerca nella data come appare (GG/MM/AAAA, G/M/AAAA, MM/AAAA) o in formato ISO', async () => {
    expect(await names('expense', '05/10/2026')).toEqual(['Caffè al bar']);
    expect(await names('expense', '5/10/2026')).toEqual(['Caffè al bar']);
    expect(await names('expense', '10/2026')).toEqual(['Affitto ottobre', 'Caffè al bar']);
    expect(await names('expense', '2026-11')).toEqual(['Cena fuori']);
    expect(await names('expense', '2026-11-20')).toEqual(['Cena fuori']);
  });

  it('più parole: tutte devono comparire (anche in campi diversi)', async () => {
    expect(await names('expense', 'bar mattina')).toEqual(['Caffè al bar']); // nome + tag
    expect(await names('expense', 'svago 11/2026')).toEqual(['Cena fuori']); // categoria + data
    expect(await names('expense', 'conto b')).toEqual(['Affitto ottobre', 'Caffè al bar']); // «b» è un testo parziale: compare in «ottobre» e «bar»
    expect(await names('expense', 'bar pizzeria')).toEqual([]); // parole di righe diverse
  });

  it('si combina con il filtro del periodo', async () => {
    expect(await names('expense', 'svago', OCT)).toEqual(['Caffè al bar']);
    expect(await names('expense', 'svago', ALL)).toEqual(['Caffè al bar', 'Cena fuori']);
    expect(await names('expense', 'cena', OCT)).toEqual([]);
  });

  it('Risparmi e Investimenti: nome, descrizione, categoria, conto e data (non hanno i tag)', async () => {
    expect(await names('saving', 'emergenza')).toEqual(['Fondo emergenza']);
    expect(await names('saving', 'accantonamento')).toEqual(['Fondo emergenza']);
    expect(await names('saving', '10/2026 conto')).toEqual(['Fondo emergenza']);
    expect(await names('saving', 'lavoro')).toEqual([]);
    expect(await names('investment', 'mondo')).toEqual(['ETF Mondo']);
    expect(await names('investment', 'globale')).toEqual(['ETF Mondo']);
    expect(await names('investment', '09/2026')).toEqual(['ETF Mondo']); // data = data di inizio
    expect(await names('investment', 'prepagata')).toEqual(['ETF Mondo']);
    expect(await names('investment', 'conto')).toEqual([]); // il suo conto è «Carta prepagata»
  });

  it('le entità non ricercabili ignorano la ricerca (tutte le righe); i Conti la applicano', async () => {
    expect(await api.listEntities('payer', undefined, 'zzz')).toHaveLength((await api.listEntities('payer')).length);
    expect(await api.listEntities('account', undefined, 'zzz')).toHaveLength(0);
    expect(await api.listEntities('account')).toHaveLength(2); // i 2 conti dell'utente
    expect((await api.getAccountsWithBalance('zzz'))).toHaveLength(0);
    expect((await api.getAccountsWithBalance())).toHaveLength(2);
  });

  it('aggiorna anche il riepilogo: totali, categorie e priorità riguardano solo le righe trovate', async () => {
    const all = await api.getSummary('expense', ALL);
    expect(all).toMatchObject({ count: 3, total: 643 });
    const found = await api.getSummary('expense', ALL, 'svago');
    expect(found).toMatchObject({ count: 2, total: 43 });
    expect(found.byCategory.map((c) => c.categoryName)).toEqual(['Svago']);
    expect(found.byPriority.principali.amount).toBe(0);
    expect(found.byPriority.extra).toMatchObject({ amount: 43, count: 2 });
    const none = await api.getSummary('expense', ALL, 'inesistente');
    expect(none).toMatchObject({ count: 0, total: 0, byCategory: [] });
  });

  it('i mesi della media restano quelli del periodo, non delle sole righe trovate', async () => {
    // tutte le spese: da ottobre a novembre = 2 mesi. «caffe» trova solo una riga di ottobre.
    const caffe = await api.getSummary('expense', ALL, 'caffe');
    expect(caffe.count).toBe(1);
    expect(caffe.months).toBe(2);
    expect(caffe.byCategory[0].avgPerMonth).toBe(1.5); // 3 / 2 mesi, non 3 / 1
    expect((await api.getSummary('expense', ALL)).months).toBe(2);
    expect((await api.getSummary('expense', OCT, 'caffe')).months).toBe(1);
  });

  it('aggiorna anche il grafico delle entrate per anno e categoria (tutti gli anni, ristretto dalla ricerca)', async () => {
    const all = await api.getIncomeByYearCategory();
    expect(all.years).toEqual([2025, 2026]);
    const caffe = await api.getIncomeByYearCategory('caffe'); // trova solo il rimborso del 2025
    expect(caffe.years).toEqual([2025]);
    expect(caffe.matrix['2025'][String(f.catSalary)]).toBe(10);
    const ottobre = await api.getIncomeByYearCategory('ottobre');
    expect(ottobre.years).toEqual([2026]);
    expect(ottobre.matrix['2026'][String(f.catSalary)]).toBe(2000);
    expect((await api.getIncomeByYearCategory('zzz')).categories).toEqual([]);
  });

  it('il riepilogo delle entrate segue la ricerca', async () => {
    const found = await api.getSummary('income', ALL, 'lavoro');
    expect(found).toMatchObject({ count: 1, total: 2000 });
  });

  it('l\'esportazione CSV contiene solo le righe trovate', async () => {
    const all = await api.exportEntityCsv('expense', ALL);
    expect(all.count).toBe(3);
    const found = await api.exportEntityCsv('expense', ALL, 'svago 11/2026');
    expect(found.count).toBe(1);
    expect(found.csv).toContain('Cena fuori');
    expect(found.csv).not.toContain('Affitto');
    expect((await api.exportEntityCsv('account', undefined, 'zzz')).count).toBe(0); // anche i conti seguono la ricerca
    expect((await api.exportEntityCsv('account')).count).toBe(2);
  });
});
