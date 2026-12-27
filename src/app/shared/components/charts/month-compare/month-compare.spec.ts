import { categoryRows } from '../category-breakdown/category-breakdown.component';
import { monthGap, runningTotals } from './month-compare.component';

describe('month against month', () => {
  const previous = runningTotals([10, 0, 30, 100]);

  it('compares a running month at the same day and a finished one whole', () => {
    const now = runningTotals([5, 5]);
    expect([monthGap(now, previous, true), monthGap(now, previous, false)]).toEqual([0, -130]);
  });

  it('says nothing when the month before had no spending', () => {
    expect(monthGap([5], [0, 0], true)).toBeNull();
    expect(monthGap([], previous, true)).toBeNull();
  });

  it('ranks categories with their share and movement', () => {
    const rows = categoryRows([{ name: 'Food', value: 25 }, { name: 'Rent', value: 75 }], [{ name: 'Rent', value: 80 }]);
    expect(rows.map((r) => [r.name, r.share, r.change, r.isNew])).toEqual([['Rent', 75, -5, false], ['Food', 25, 25, true]]);
    expect(categoryRows([{ name: 'Food', value: 1 }], [])[0].change).toBeNull();
  });
});
