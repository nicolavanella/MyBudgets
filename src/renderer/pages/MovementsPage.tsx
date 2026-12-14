import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import type { EntityKey } from '../../shared/entities';
import type { Lookups } from '../../shared/types';
import { ChartCanvas } from '../components/ChartCanvas';
import { AmountCharts } from '../components/SavingsCharts';
import { ColumnPicker } from '../components/ColumnPicker';
import { EntityManager, entityPickerGroup } from '../components/EntityManager';
import { PeriodFilterBar } from '../components/PeriodFilter';
import { SearchBox } from '../components/SearchBox';
import { SummaryTables } from '../components/SummaryTables';
import { api } from '../lib/api';
import { categoryBaseColor, priorityColor, shadesOf, typeColors } from '../lib/colors';
import { defaultPeriod } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useColumnPrefs } from '../lib/useColumnPrefs';
import { useDebounced } from '../lib/useDebounced';

interface Props {
  kind: 'expense' | 'income' | 'saving' | 'investment';
  lookups: Lookups;
}

const PAGE: Record<Props['kind'], { title: string; filter: 'month' | 'year'; sumField?: string; placeholder: string }> = {
  expense: { title: 'Spese', filter: 'month', placeholder: 'Cerca in nome, descrizione, categoria, data, conto, tag…' },
  income: { title: 'Entrate', filter: 'year', placeholder: 'Cerca in nome, descrizione, categoria, data, conto, tag…' },
  saving: { title: 'Risparmi', filter: 'year', sumField: 'currentAmount', placeholder: 'Cerca in nome, descrizione, categoria, data, conto…' },
  investment: { title: 'Investimenti', filter: 'year', sumField: 'investedAmount', placeholder: 'Cerca in nome, descrizione, categoria, data, conto…' },
};

/**
 * Pagina di elenco per spese, entrate, risparmi e investimenti: filtro per periodo + ricerca.
 * La ricerca restringe tabella, totale, riepiloghi e grafici. I grafici usano i colori dei
 * gruppi di categorie (vedi `lib/colors`).
 */
/** Colonne nascoste di partenza (finché l'utente non sceglie): nelle Entrate Note e Tag. */
const DEFAULT_HIDDEN: Record<Props['kind'], string[]> = { expense: [], income: ['notes', 'tags'], saving: [], investment: [] };

export function MovementsPage({ kind, lookups }: Props) {
  const cfg = PAGE[kind];
  const columns = useColumnPrefs(kind, DEFAULT_HIDDEN[kind]);
  const pickerGroups = useMemo(() => [entityPickerGroup(kind as EntityKey)], [kind]);
  const [period, setPeriod] = useState(defaultPeriod(cfg.filter));
  const [version, setVersion] = useState(0);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText.trim(), 250);
  const hasSummary = kind === 'expense' || kind === 'income';

  const summary = useAsync(
    () => (hasSummary ? api.getSummary(kind as 'expense' | 'income', period, search || undefined) : Promise.resolve(null)),
    [kind, period.filter, period.month, period.year, version, search],
  );
  const byYear = useAsync(
    () => (kind === 'income' ? api.getIncomeByYearCategory(search || undefined) : Promise.resolve(null)),
    [kind, version, search],
  );

  const groupColors = useMemo(() => typeColors(lookups.categoryGroups), [lookups.categoryGroups]);

  // Spese: una barra per categoria, nell'ordine della tabella category; colore del gruppo, più scuro per le categorie «extra».
  const expenseBars = useMemo(() => {
    if (kind !== 'expense' || !summary.data) return null;
    return summary.data.byCategory.map((c) => ({
      ...c,
      color: priorityColor(categoryBaseColor(lookups, c.categoryID), c.categoryPriority),
    }));
  }, [kind, summary.data, lookups]);

  // Entrate: barre impilate per anno; le categorie dello stesso gruppo hanno sfumature del colore del gruppo.
  const incomeColors = useMemo(() => {
    if (kind !== 'income' || !byYear.data) return null;
    const perGroup = new Map<number, number[]>();
    for (const cat of byYear.data.categories) {
      const groupID = lookups.categories.find((c) => c.id === cat.id)?.groupID ?? -1;
      perGroup.set(groupID, [...(perGroup.get(groupID) ?? []), cat.id]);
    }
    const colors = new Map<number, string>();
    for (const ids of perGroup.values()) {
      const shades = shadesOf(categoryBaseColor(lookups, ids[0]), ids.length);
      ids.forEach((id, i) => colors.set(id, shades[i]));
    }
    return colors;
  }, [kind, byYear.data, lookups]);

  const chart = useMemo<ChartConfiguration | null>(() => {
    if (expenseBars) {
      return {
        type: 'bar',
        data: {
          labels: expenseBars.map((c) => c.categoryName),
          datasets: [{ data: expenseBars.map((c) => c.amount), backgroundColor: expenseBars.map((c) => c.color) }],
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
      };
    }
    if (kind === 'income' && byYear.data && incomeColors) {
      const { years, categories, matrix } = byYear.data;
      return {
        type: 'bar',
        data: {
          labels: years.map(String),
          datasets: categories.map((cat) => ({
            label: cat.name,
            data: years.map((y) => matrix[String(y)]?.[String(cat.id)] ?? 0),
            backgroundColor: incomeColors.get(cat.id) ?? groupColors.INCOME,
          })),
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } } },
      };
    }
    return null;
  }, [expenseBars, kind, byYear.data, incomeColors, groupColors]);

  // Legenda delle spese: due rossi, uno per le categorie principali (priorità 0) e uno per le extra.
  const priorities = expenseBars ? [...new Set(expenseBars.map((c) => c.categoryPriority))].sort((a, b) => a - b) : [];

  return (
    <div>
      <h2>{cfg.title}</h2>
      <PeriodFilterBar value={period} onChange={setPeriod}>
        <SearchBox value={searchText} onChange={setSearchText} placeholder={cfg.placeholder} />
        <ColumnPicker groups={pickerGroups} hidden={columns.hidden} onChange={columns.change} onReset={columns.reset} />
      </PeriodFilterBar>
      <EntityManager
        entityKey={kind as EntityKey}
        lookups={lookups}
        period={period}
        search={search}
        hiddenColumns={columns.hidden}
        sumField={cfg.sumField}
        exportable
        importable={kind === 'expense'}
        onChanged={() => setVersion((v) => v + 1)}
      />
      {(kind === 'saving' || kind === 'investment') && <AmountCharts kind={kind} period={period} search={search} version={version} />}
      {summary.data && <SummaryTables summary={summary.data} showCategories />}
      {chart && (
        <section className="card">
          <h3>{kind === 'expense' ? 'Spese per categoria' : 'Entrate per anno e categoria'}</h3>
          {kind === 'expense' && expenseBars && expenseBars.length > 0 && (
            <div className="legend" data-testid="expense-legend">
              {priorities.map((p) => (
                <span key={p}>
                  <span className="swatch" style={{ background: priorityColor(groupColors.EXPENSE, p) }} aria-hidden="true" />
                  {p === 0 ? 'Principali' : priorities.filter((x) => x !== 0).length > 1 ? `Extra (priorità ${p})` : 'Extra'}
                </span>
              ))}
            </div>
          )}
          <ChartCanvas config={chart} height={300} testId={kind === 'expense' ? 'chart-expense' : 'chart-income'} />
        </section>
      )}
    </div>
  );
}
