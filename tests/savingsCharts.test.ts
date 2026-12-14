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

import { buildAmountCharts, buildInvestmentsCharts } from '../src/main/services/savingsCharts';

describe('grafici Investimenti (F44)', () => {
  // gli investimenti hanno la data di inizio in `startDate` (non `date`)
  const inv = (startDate: string, name: string, accountID: number, investedAmount: number, currentValue = 0) => ({ id: 1, startDate, name, accountID, investedAmount, currentValue });
  const accts = new Map([[1, 'Broker'], [2, 'Banca']]);
  const all = [inv('2024-01-10', 'ETF Mondo', 1, 1000, 1200), inv('2024-06-10', 'etf mondo', 2, 500, 450), inv('2026-02-01', 'Oro', 1, 300, 330)];

  it('usano l\'importo INVESTITO (non il valore attuale), per nome e per conto', () => {
    const c = buildInvestmentsCharts(all, all, accts);
    expect(c.byName).toEqual([{ label: 'ETF Mondo', value: 1500, percent: 83.33 }, { label: 'Oro', value: 300, percent: 16.67 }]);
    expect(c.byAccount).toEqual([{ label: 'Broker', value: 1300, percent: 72.22 }, { label: 'Banca', value: 500, percent: 27.78 }]);
  });

  it('barre per anno: investito nell\'anno e cumulato, anche per gli anni vuoti; le torte seguono le voci mostrate, le barre no', () => {
    const c = buildInvestmentsCharts([all[2]], all, accts);
    expect(c.byName.map((s) => s.label)).toEqual(['Oro']);
    expect(c.yearly).toEqual([
      { year: 2024, invested: 1500, cumulative: 1500 },
      { year: 2025, invested: 0, cumulative: 1500 },
      { year: 2026, invested: 300, cumulative: 1800 },
    ]);
  });

  it('punto di estensione: i guadagni per anno si sommano al totale con gli anni precedenti, non all\'investito dell\'anno', () => {
    const c = buildAmountCharts(all, all, accts, 'investedAmount', new Map([[2024, 100], [2026, 30]]));
    expect(c.yearly).toEqual([
      { year: 2024, value: 1500, cumulative: 1600 },
      { year: 2025, value: 0, cumulative: 1600 },
      { year: 2026, value: 300, cumulative: 1930 },
    ]);
  });

  it('nessun dato = grafici vuoti', () => {
    expect(buildInvestmentsCharts([], [], accts)).toEqual({ byName: [], byAccount: [], yearly: [] });
  });
});
