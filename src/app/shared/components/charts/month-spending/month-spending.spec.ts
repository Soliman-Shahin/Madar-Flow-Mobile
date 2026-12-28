import { monthlyAverage, monthlyTotals } from './month-spending.component';

describe('spending by month', () => {
  const day = (m: number, d: number, value: number) => ({ value, date: new Date(2026, m - 1, d) });

  it('sums days into months from the first month with spending, keeping later empty ones', () => {
    const months = monthlyTotals([day(1, 1, 0), day(2, 3, 10), day(2, 4, 5), day(3, 1, 0), day(4, 1, 30)]);
    expect(months.map((m) => [m.month, m.value])).toEqual([[2, 15], [3, 0], [4, 30]]);
    expect(monthlyTotals([day(1, 1, 0)])).toEqual([]);
  });

  it('leaves the running month out of the average', () => {
    const months = monthlyTotals([day(2, 1, 10), day(3, 1, 20), day(4, 1, 1)]);
    expect(monthlyAverage(months, new Date(2026, 3, 2))).toBe(15);
    expect(monthlyAverage(months.slice(2), new Date(2026, 3, 2))).toBeNull();
  });
});
