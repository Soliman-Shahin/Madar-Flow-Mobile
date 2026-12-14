import { buildDaySummary, nextSummaryTime } from './day-summary';

const cats = [
  { _id: 'food', title: 'Food', type: 'outcome' },
  { _id: 'fun', title: 'Fun', type: 'outcome' },
  { _id: 'pay', title: 'Salary', type: 'income' },
];
const now = new Date(2026, 11, 14, 20, 0);
const at = (h: number, d = 14) => new Date(2026, 11, d, h, 0);

describe('buildDaySummary', () => {
  it('adds up today only, ignoring other days and deleted rows', () => {
    const s = buildDaySummary(
      [
        { description: 'Lunch', amount: 80, category: 'food', date: at(13) },
        { description: 'Cinema', amount: 120, category: 'fun', date: at(18) },
        { description: 'Coffee', amount: 30, category: 'food', date: at(9) },
        { description: 'Pay', amount: 5000, category: 'pay', date: at(8) },
        { description: 'Yesterday', amount: 999, category: 'food', date: at(12, 13) },
        { description: 'Gone', amount: 70, category: 'food', date: at(10), _isDeleted: true },
      ],
      cats,
      now
    );
    expect(s.count).toBe(4);
    expect(s.expense).toBe(230);
    expect(s.income).toBe(5000);
    expect(s.topCategory).toEqual({ name: 'Fun', total: 120 });
  });

  it('is empty when nothing was recorded', () => {
    expect(buildDaySummary([], cats, now)).toEqual({ count: 0, income: 0, expense: 0, topCategory: undefined });
  });

  it('has no top category when only income came in', () => {
    const s = buildDaySummary([{ description: 'Pay', amount: 10, category: 'pay', date: at(8) }], cats, now);
    expect(s.topCategory).toBeUndefined();
  });
});

describe('nextSummaryTime', () => {
  it('is later today when the hour has not come yet', () => {
    const r = nextSummaryTime(new Date(2026, 11, 14, 20, 30), 21);
    expect(r.today).toBeTrue();
    expect(r.at.getHours()).toBe(21);
    expect(r.at.getDate()).toBe(14);
  });

  it('is tomorrow once the hour has passed', () => {
    const r = nextSummaryTime(new Date(2026, 11, 14, 22, 0), 21);
    expect(r.today).toBeFalse();
    expect(r.at.getDate()).toBe(15);
  });

  it('is tomorrow at exactly the hour', () => {
    expect(nextSummaryTime(new Date(2026, 11, 14, 21, 0), 21).today).toBeFalse();
  });

  it('clamps nonsense hours', () => {
    expect(nextSummaryTime(new Date(2026, 11, 14, 1, 0), 99).at.getHours()).toBe(23);
  });
});
