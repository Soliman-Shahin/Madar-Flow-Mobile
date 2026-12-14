import { expectedIncomeNotYetReceived, normalizeIncomeLabel , receivedThisMonth } from './income-received';

const listed = [
  { label: 'Salary', amount: 45000 },
  { label: 'Freelance', amount: 5000 },
];

describe('expectedIncomeNotYetReceived', () => {
  it('adds every listed income when nothing has arrived', () => {
    expect(expectedIncomeNotYetReceived(listed, new Set())).toBe(50000);
    expect(expectedIncomeNotYetReceived(listed, undefined)).toBe(50000);
  });
  it('does not add an income twice once its deposit is recorded', () => {
    expect(expectedIncomeNotYetReceived(listed, new Set([normalizeIncomeLabel(' salary ')]))).toBe(5000);
    expect(expectedIncomeNotYetReceived(listed, new Set(['salary', 'freelance']))).toBe(0);
  });
  it('ignores missing or bad amounts', () => {
    expect(expectedIncomeNotYetReceived([{ label: 'x' }, { label: 'y', amount: NaN }], new Set())).toBe(0);
  });
});

describe('receivedThisMonth', () => {
  const cats = [{ _id: 'pay', type: 'income' }, { _id: 'food', type: 'outcome' }];
  const now = new Date(2026, 11, 14);
  const at = (d: number, m = 11) => new Date(2026, m, d, 10);

  it('adds up this month\'s deposits under the income\'s name', () => {
    const m = receivedThisMonth(
      [
        { description: ' Salary ', amount: 5000, category: 'pay', date: at(1) },
        { description: 'salary', amount: 4000, category: 'pay', date: at(3) },
        { description: 'Salary', amount: 100, category: 'pay', date: at(30, 10) },
        { description: 'Salary', amount: 50, category: 'food', date: at(2) },
        { description: 'Salary', amount: 70, category: 'pay', date: at(2), _isDeleted: true },
        { description: '', amount: 9, category: 'pay', date: at(2) },
      ],
      cats,
      now
    );
    expect([...m.entries()]).toEqual([['salary', 9000]]);
  });

  it('reads the type from a populated category too', () => {
    const m = receivedThisMonth([{ description: 'Gig', amount: 10, category: { type: 'income' }, date: at(4) }], [], now);
    expect(m.get('gig')).toBe(10);
  });
});
