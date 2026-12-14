import { budgetLevel, budgetSummary, monthKey, monthSpentByCategory, totalOf, worsened } from './budget-status';

describe('budgetLevel', () => {
  it('is ok below 80%, warn from 80%, over at the limit', () => {
    expect(budgetLevel(79, 100)).toBe('ok');
    expect(budgetLevel(80, 100)).toBe('warn');
    expect(budgetLevel(99.99, 100)).toBe('warn');
    expect(budgetLevel(100, 100)).toBe('over');
    expect(budgetLevel(250, 100)).toBe('over');
  });

  it('never warns without a limit', () => {
    expect(budgetLevel(500, 0)).toBe('ok');
    expect(budgetLevel(500, -5)).toBe('ok');
  });
});

describe('worsened', () => {
  it('is true only when the level gets worse', () => {
    expect(worsened(undefined, 'warn')).toBeTrue();
    expect(worsened('warn', 'warn')).toBeFalse();
    expect(worsened('warn', 'over')).toBeTrue();
    expect(worsened('over', 'warn')).toBeFalse();
    expect(worsened(undefined, 'ok')).toBeFalse();
  });
});

describe('monthSpentByCategory', () => {
  const now = new Date(2026, 11, 14);
  const cats = [
    { _id: 'food', type: 'outcome' },
    { _id: 'pay', type: 'income' },
    { _id: 'x', _clientId: 'offline_x', type: 'outcome' },
  ];
  const d = (day: number, month = 11) => new Date(2026, month, day, 10);

  it('adds up this month\'s spending per category and ignores the rest', () => {
    const s = monthSpentByCategory(
      [
        { amount: 80, category: 'food', date: d(2) },
        { amount: '20.5', category: { _id: 'food', type: 'outcome' }, date: d(5) },
        { amount: 5000, category: 'pay', date: d(1) },
        { amount: 70, category: 'food', date: d(30, 10) },
        { amount: 9, category: 'food', date: d(3), _isDeleted: true },
        { amount: 12, category: 'offline_x', date: d(4) },
        { amount: 1, category: 'missing', date: d(4) },
        { amount: 'abc', category: 'food', date: d(4) },
      ],
      cats,
      now
    );
    expect(s).toEqual({ food: 100.5, x: 12 });
  });

  it('keys a month the same way everywhere', () => {
    expect(monthKey(new Date(2026, 0, 5))).toBe('2026-01');
  });

  it('adds everything spent in the month for the overall budget', () => {
    expect(totalOf({ a: 100.5, b: 20.25 })).toBe(120.75);
    expect(totalOf({})).toBe(0);
  });
});

describe('budgetSummary', () => {
  it('counts the limits set and the ones close or over, overall included', () => {
    const r = budgetSummary({ overall: 1000, byCategory: { food: 500, fun: 200 } }, { food: 450, fun: 10, car: 600 });
    // overall: 1060 of 1000 is over, food 90% is close, fun is fine
    expect(r).toEqual({ set: 3, atRisk: 2 });
  });

  it('is empty when nothing is set', () => {
    expect(budgetSummary({ overall: null, byCategory: {} }, { food: 5 })).toEqual({ set: 0, atRisk: 0 });
  });
});
