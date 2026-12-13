import { accountBalance, totalInCurrency } from './account-balance';
import { Account } from './account.types';

const acc = (id: string, openingBalance: number, currency = 'EGP', extra: Partial<Account> = {}): Account => ({
  id, ownerUserId: 'u', name: id, kind: 'bank', currency, openingBalance,
  isArchived: false, updatedAt: '', synced: 1, ...extra,
});

describe('account balance', () => {
  it('adds income and subtracts outcome', () => {
    const a = acc('a', 100);
    expect(accountBalance(a, [
      { accountId: 'a', amount: 50, type: 'income' },
      { accountId: 'a', amount: 30.1, type: 'outcome' },
    ])).toBe(119.9);
  });
  it('ignores other accounts, unassigned and deleted entries', () => {
    const a = acc('a', 0);
    expect(accountBalance(a, [
      { accountId: 'b', amount: 5, type: 'income' },
      { amount: 5, type: 'income' },
      { accountId: 'a', amount: 5, type: 'income', isDeleted: true },
    ])).toBe(0);
  });
  it('allows a negative balance', () => {
    expect(accountBalance(acc('a', -200), [{ accountId: 'a', amount: 50, type: 'outcome' }])).toBe(-250);
  });
  it('totals one currency, skipping archived and deleted accounts', () => {
    const accounts = [acc('a', 10), acc('b', 20), acc('c', 30, 'USD'), acc('d', 40, 'EGP', { isArchived: true }), acc('e', 50, 'EGP', { deleted: true })];
    expect(totalInCurrency(accounts, [], 'EGP')).toBe(30);
  });
  it('moves money between accounts without changing the total', () => {
    const bank = acc('bank', 5000);
    const cash = acc('cash', 100);
    const t = [{ fromAccountId: 'bank', toAccountId: 'cash', amount: 4000 }];
    expect(accountBalance(bank, [], t)).toBe(1000);
    expect(accountBalance(cash, [], t)).toBe(4100);
    expect(totalInCurrency([bank, cash], [], 'EGP', t)).toBe(5100);
    expect(accountBalance(bank, [], [{ ...t[0], deleted: true }])).toBe(5000);
  });
});
