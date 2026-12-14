import { describe, expect, it } from 'vitest';
import { entityPickerGroup } from '../src/renderer/components/EntityManager';
import { toPickerGroup, visibleColumns, type TableColumn } from '../src/renderer/components/ColumnTable';

const col = (key: string, locked = false): TableColumn<{ id: number }> => ({ key, label: key.toUpperCase(), locked, cell: () => null });

describe('colonne visibili (F35)', () => {
  const columns = [col('name', true), col('qty'), col('tags')];

  it('nasconde solo le colonne indicate come `<tabella>.<chiave>` della tabella giusta', () => {
    expect(visibleColumns('positions', columns, ['positions.tags']).map((c) => c.key)).toEqual(['name', 'qty']);
    expect(visibleColumns('operations', columns, ['positions.tags']).map((c) => c.key)).toEqual(['name', 'qty', 'tags']);
  });

  it('le colonne bloccate restano sempre visibili, anche se indicate tra le nascoste', () => {
    expect(visibleColumns('t', columns, ['t.name', 't.qty', 't.tags']).map((c) => c.key)).toEqual(['name']);
  });

  it('il gruppo del selettore usa chiavi complete e riporta le colonne bloccate', () => {
    expect(toPickerGroup('positions', 'Posizioni', columns)).toEqual({
      id: 'positions', label: 'Posizioni',
      columns: [{ key: 'positions.name', label: 'NAME', locked: true }, { key: 'positions.qty', label: 'QTY', locked: false }, { key: 'positions.tags', label: 'TAGS', locked: false }],
    });
  });

  it('Entrate: il selettore elenca tutte le colonne della tabella (Note e Tag comprese); Data e Nome sono bloccate', () => {
    const group = entityPickerGroup('income');
    const keys = group.columns.map((c) => c.key);
    expect(keys).toEqual(expect.arrayContaining(['notes', 'tags', 'description', 'amount']));
    expect(group.columns.filter((c) => c.locked).map((c) => c.key).sort()).toEqual(['date', 'name']);
  });

  it('Investimenti: la data di inizio è bloccata; le colonne extra (se presenti) sono nascondibili', () => {
    const group = entityPickerGroup('investment', [{ key: 'gain', label: 'Guadagno', render: () => null }]);
    expect(group.columns.find((c) => c.key === 'startDate')?.locked).toBe(true);
    expect(group.columns.find((c) => c.key === 'gain')).toEqual({ key: 'gain', label: 'Guadagno' });
  });
});
