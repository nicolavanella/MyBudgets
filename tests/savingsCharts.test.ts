import { describe, expect, it } from 'vitest';
import { buildSavingsCharts } from '../src/main/services/savingsCharts';

const row = (date: string, name: string, accountID: number, currentAmount: number) => ({ id: 1, date, name, accountID, currentAmount });
const accounts = new Map([[1, 'Conto A'], [2, 'Conto B']]);

describe('grafici Risparmi (F38)', () => {
  const all = [
    row('2024-03-01', 'Fondo emergenze', 1, 100), row('2024-09-01', 'fondo EMERGENZE', 2, 50),
    row('2026-01-01', 'Vacanze', 1, 300), row('2026-02-01', 'Vacanze', 1, -20),
  ];

  it('torta per nome: stesso nome (senza maiuscole) sommato, dal valore maggiore, con percentuali', () => {
    const { byName } = buildSavingsCharts(all, all, accounts);
    expect(byName).toEqual([{ label: 'Vacanze', value: 280, percent: 65.12 }, { label: 'Fondo emergenze', value: 150, percent: 34.88 }]);
  });

  it('torta per conto: somma per conto con il nome del conto', () => {
    const { byAccount } = buildSavingsCharts(all, all, accounts);
    expect(byAccount).toEqual([{ label: 'Conto A', value: 380, percent: 88.37 }, { label: 'Conto B', value: 50, percent: 11.63 }]);
  });

  it('le torte usano solo le voci mostrate (filtro/ricerca), le barre sempre tutte', () => {
    const shown = all.filter((r) => r.name === 'Vacanze');
    const c = buildSavingsCharts(shown, all, accounts);
    expect(c.byName.map((s) => s.label)).toEqual(['Vacanze']);
    expect(c.yearly.map((y) => y.year)).toEqual([2024, 2025, 2026]);
  });

  it('barre per anno: risparmiato nell\'anno e cumulato con gli anni precedenti, anche per gli anni senza dati', () => {
    expect(buildSavingsCharts(all, all, accounts).yearly).toEqual([
      { year: 2024, saved: 150, cumulative: 150 },
      { year: 2025, saved: 0, cumulative: 150 },
      { year: 2026, saved: 280, cumulative: 430 },
    ]);
  });

  it('somme non positive restano fuori dalla torta; conto sconosciuto ha un nome di riserva; niente dati = grafici vuoti', () => {
    const c = buildSavingsCharts([row('2026-01-01', 'Debito', 9, -5), row('2026-01-02', 'Zero', 1, 0)], [], accounts);
    expect(c.byName).toEqual([]);
    expect(c.byAccount).toEqual([]);
    expect(buildSavingsCharts([row('2026-01-01', 'X', 9, 5)], [], accounts).byAccount[0].label).toBe('Conto 9');
    expect(buildSavingsCharts([], [], accounts)).toEqual({ byName: [], byAccount: [], yearly: [] });
  });
});
