import type { ReactNode } from 'react';
import type { Period } from '../../shared/types';
import { api } from '../lib/api';
import { MONTH_NAMES, yearOptions } from '../lib/format';
import { useAsync } from '../lib/useAsync';

/** Selettore del periodo: Mese / Anno / Tutto, con mese e anno. */
export function PeriodFilterBar({ value, onChange, children }: { value: Period; onChange: (p: Period) => void; children?: ReactNode }) {
  // Gli anni partono dalla prima voce dell'utente (se la richiesta fallisce restano l'anno corrente e il prossimo).
  const firstYear = useAsync(() => api.getFirstEntryYear(), []);
  const years = yearOptions(firstYear.data ?? null, new Date(), value.year);
  return (
    <div className="toolbar" data-testid="period-filter">
      <select aria-label="Filtro" value={value.filter} onChange={(e) => onChange({ ...value, filter: e.target.value as Period['filter'] })}>
        <option value="month">Mese</option>
        <option value="year">Anno</option>
        <option value="all">Tutto</option>
      </select>
      <select aria-label="Mese" disabled={value.filter !== 'month'} value={value.month} onChange={(e) => onChange({ ...value, month: Number(e.target.value) })}>
        {MONTH_NAMES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
      </select>
      <select aria-label="Anno" disabled={value.filter === 'all'} value={value.year} onChange={(e) => onChange({ ...value, year: Number(e.target.value) })}>
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
      {children}
    </div>
  );
}
