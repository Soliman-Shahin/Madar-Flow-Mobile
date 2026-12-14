import { monthFlowByAccount } from './account-flow';

const now = new Date(2026, 11, 14, 12);
const at = (d: number, m = 11) => new Date(2026, m, d, 10);

describe('monthFlowByAccount', () => {
  it('adds up income and spending per account for this month only', () => {
    const f = monthFlowByAccount(
      [
        { accountId: 'a', amount: 100, type: 'outcome', date: at(2) },
        { accountId: 'a', amount: 50.5, type: 'outcome', date: at(9) },
        { accountId: 'a', amount: 3000, type: 'income', date: at(1) },
        { accountId: 'b', amount: 20, type: 'outcome', date: at(5) },
        { accountId: 'a', amount: 999, type: 'outcome', date: at(30, 10) },
        { accountId: 'a', amount: 999, type: 'outcome', date: at(2), isDeleted: true },
        { accountId: null, amount: 7, type: 'outcome', date: at(3) },
        { accountId: 'a', amount: 5, type: 'outcome' },
      ],
      now
    );
    expect(f).toEqual({ a: { income: 3000, spent: 150.5 }, b: { income: 0, spent: 20 } });
  });

  it('is empty when nothing happened', () => {
    expect(monthFlowByAccount([], now)).toEqual({});
  });
});
