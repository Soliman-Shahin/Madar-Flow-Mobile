import { expectedIncomeNotYetReceived, normalizeIncomeLabel } from './income-received';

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
