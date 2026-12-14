import type { SummaryData } from '../../shared/types';
import { formatNumber } from '../lib/format';

/** Tabelle di riepilogo per categoria e per priorità (pagine Spese ed Entrate). */
export function SummaryTables({ summary, showCategories = true }: { summary: SummaryData; showCategories?: boolean }) {
  const { principali, extra } = summary.byPriority;
  return (
    <div className="grid-2">
      {showCategories && (
        <section className="card">
          <h3>Per categoria</h3>
          <table>
            <thead><tr><th>Categoria</th><th className="num">Voci</th><th className="num">Totale</th><th className="num">Media/mese</th><th className="num">%</th></tr></thead>
            <tbody>
              {summary.byCategory.map((c) => (
                <tr key={c.categoryID}>
                  <td>{c.categoryName}</td><td className="num">{c.count}</td>
                  <td className="num">{formatNumber(c.amount)}</td>
                  <td className="num">{formatNumber(c.avgPerMonth)}</td>
                  <td className="num">{formatNumber(c.pct)}%</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td><b>Totale</b></td><td className="num">{summary.count}</td><td className="num"><b>{formatNumber(summary.total)}</b></td><td /><td /></tr></tfoot>
          </table>
        </section>
      )}
      <section className="card">
        <h3>Per priorità</h3>
        <table>
          <thead><tr><th>Tipo</th><th className="num">Voci</th><th className="num">Totale</th><th className="num">Media/mese</th><th className="num">%</th></tr></thead>
          <tbody>
            {([['Principali', principali], ['Extra', extra]] as const).map(([label, l]) => (
              <tr key={label}>
                <td>{label}</td><td className="num">{l.count}</td>
                <td className="num">{formatNumber(l.amount)}</td>
                <td className="num">{formatNumber(l.avgPerMonth)}</td>
                <td className="num">{formatNumber(l.pct)}%</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td><b>Totale</b></td><td className="num">{summary.count}</td><td className="num"><b>{formatNumber(summary.total)}</b></td><td /><td /></tr></tfoot>
        </table>
      </section>
    </div>
  );
}
