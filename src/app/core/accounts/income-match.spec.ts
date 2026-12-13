import { matchIncome } from './income-match';

const sources = [
  { label: 'Salary', amount: 45000 },
  { label: 'Freelance', amount: 5000 },
];
const dep = (amount: number, over: Partial<{ type: 'income' | 'outcome'; currency: string }> = {}) => ({ type: 'income' as const, amount, currency: 'EGP', ...over });

describe('matchIncome', () => {
  it('finds the listed income with the same amount, or within 2%', () => {
    expect(matchIncome(dep(45000), sources, 'EGP')?.label).toBe('Salary');
    expect(matchIncome(dep(44500), sources, 'EGP')?.label).toBe('Salary');
    expect(matchIncome(dep(5000), sources, 'EGP')?.label).toBe('Freelance');
  });
  it('does not match a different amount, direction or currency', () => {
    expect(matchIncome(dep(100), sources, 'EGP')).toBeNull();
    expect(matchIncome(dep(40000), sources, 'EGP')).toBeNull();
    expect(matchIncome(dep(45000, { type: 'outcome' }), sources, 'EGP')).toBeNull();
    expect(matchIncome(dep(45000, { currency: 'USD' }), sources, 'EGP')).toBeNull();
  });
  it('takes the nearer of two close incomes', () => {
    const close = [{ label: 'A', amount: 1000 }, { label: 'B', amount: 1015 }];
    expect(matchIncome(dep(1014), close, 'EGP')?.label).toBe('B');
  });
  it('ignores sources without an amount', () => {
    expect(matchIncome(dep(10), [{ label: 'Empty', amount: 0 }], 'EGP')).toBeNull();
  });
});
