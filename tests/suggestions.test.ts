import { beforeEach, describe, expect, it } from 'vitest';
import { buildSuggestions, getEntrySuggestions } from '../src/main/services/suggestions';
import { normalizeText } from '../src/shared/text';
import { createFixture, type Fixture } from './helpers';

const row = (o: Partial<{ id: number; date: string; name: string; description: string | null; categoryID: number | null }>) =>
  ({ id: 1, date: '2026-01-01', name: 'X', description: null, categoryID: null, ...o });

describe('suggerimenti di Nome, Descrizione e Categoria (F31)', () => {
  it('un suggerimento per nome, senza distinguere maiuscole e accenti; vale la grafia più recente', () => {
    const s = buildSuggestions([
      row({ id: 1, date: '2026-01-01', name: 'caffe' }),
      row({ id: 2, date: '2026-03-01', name: 'Caffè' }),
      row({ id: 3, date: '2026-02-01', name: 'CAFFE' }),
    ]);
    expect(s.names).toHaveLength(1);
    expect(s.names[0]).toMatchObject({ name: 'Caffè', count: 3 });
  });

  it('la categoria proposta è la più usata con quel nome', () => {
    const s = buildSuggestions([
      row({ id: 1, name: 'Spesa', categoryID: 10, date: '2026-01-01' }),
      row({ id: 2, name: 'Spesa', categoryID: 20, date: '2026-01-02' }),
      row({ id: 3, name: 'Spesa', categoryID: 10, date: '2026-01-03' }),
      row({ id: 4, name: 'Spesa', categoryID: 20, date: '2026-01-04' }),
      row({ id: 5, name: 'Spesa', categoryID: 10, date: '2026-01-05' }),
    ]);
    expect(s.names[0].categoryID).toBe(10);
  });

  it('a parità di utilizzi vince la categoria più recente', () => {
    const s = buildSuggestions([
      row({ id: 1, name: 'Spesa', categoryID: 10, date: '2026-01-01' }),
      row({ id: 2, name: 'Spesa', categoryID: 20, date: '2026-02-01' }),
    ]);
    expect(s.names[0].categoryID).toBe(20);
  });

  it('la descrizione proposta è quella dell\'ultima voce che ne ha una', () => {
    const s = buildSuggestions([
      row({ id: 1, name: 'Palestra', description: 'Abbonamento mensile', date: '2026-01-01' }),
      row({ id: 2, name: 'Palestra', description: null, date: '2026-02-01' }),
      row({ id: 3, name: 'Palestra', description: 'Abbonamento annuale', date: '2025-06-01' }),
    ]);
    expect(s.names[0].description).toBe('Abbonamento mensile');
  });

  it('descrizioni distinte (senza distinguere maiuscole), con il nome della voce più recente', () => {
    const s = buildSuggestions([
      row({ id: 1, name: 'Luce', description: 'Bolletta', date: '2026-01-01' }),
      row({ id: 2, name: 'Gas', description: 'bolletta', date: '2026-02-01' }),
      row({ id: 3, name: 'Gas', description: '', date: '2026-03-01' }),
    ]);
    expect(s.descriptions).toEqual([{ text: 'bolletta', name: 'Gas' }]);
  });

  it('ignora i nomi vuoti e senza categoria non propone nulla', () => {
    const s = buildSuggestions([row({ id: 1, name: '   ' }), row({ id: 2, name: 'Mare', categoryID: null })]);
    expect(s.names).toEqual([{ name: 'Mare', description: '', categoryID: null, count: 1 }]);
  });

  it('l\'ordine dei suggerimenti parte dal più recente', () => {
    const s = buildSuggestions([row({ id: 1, name: 'Vecchio', date: '2020-01-01' }), row({ id: 2, name: 'Nuovo', date: '2026-01-01' })]);
    expect(s.names.map((n) => n.name)).toEqual(['Nuovo', 'Vecchio']);
  });

  it('normalizeText ignora accenti, maiuscole e spazi multipli', () => {
    expect(normalizeText('  CAFFÈ   Bar ')).toBe('caffe bar');
  });
});

describe('suggerimenti dal database', () => {
  let f: Fixture;
  beforeEach(async () => { f = await createFixture(); });

  it('usano solo le voci dell\'utente e del tipo richiesto', async () => {
    const ins = (table: string, user: number, name: string, cat: number, acc: number) =>
      f.db.execute(`INSERT INTO \`${table}\` (\`userID\`,\`categoryID\`,\`accountID\`,\`name\`,\`description\`,\`date\`,\`amount\`,\`currency\`) VALUES (?,?,?,?,?,?,?,?)`,
        [user, cat, acc, name, `desc ${name}`, '2026-05-01', 10, 'EUR']);
    await ins('expense', f.userId, 'Pizza', f.catExtra, f.accountA);
    await ins('expense', f.otherUserId, 'Segreto', f.catExtra, f.otherAccount);
    await ins('income', f.userId, 'Stipendio', f.catSalary, f.accountA);

    const expenses = await getEntrySuggestions(f.db, f.userId, 'expense');
    expect(expenses.names).toEqual([{ name: 'Pizza', description: 'desc Pizza', categoryID: f.catExtra, count: 1 }]);
    const incomes = await getEntrySuggestions(f.db, f.userId, 'income');
    expect(incomes.names.map((n) => n.name)).toEqual(['Stipendio']);
    expect((await getEntrySuggestions(f.db, f.otherUserId, 'expense')).names.map((n) => n.name)).toEqual(['Segreto']);
  });
});
