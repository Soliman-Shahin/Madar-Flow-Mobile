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

describe('balances with random movements', () => {
  /** Small seeded generator, so a failure repeats. */
  const random = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  it('always equals the same sum in whole cents, and transfers never change the total', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed);
      const cents = () => 1 + Math.floor(next() * 5_000_000);
      const ids = ['a', 'b', 'c'];
      const opening = ids.map(() => cents() - 2_500_000);
      const accounts = ids.map((id, i) => ({ id, openingBalance: opening[i] / 100 }));
      const expected = [...opening];
      const pick = () => Math.floor(next() * 3);

      const entries = Array.from({ length: 60 }, () => {
        const [i, c, income, isDeleted] = [pick(), cents(), next() < 0.4, next() < 0.1];
        if (!isDeleted) expected[i] += income ? c : -c;
        return { accountId: ids[i], amount: c / 100, type: income ? ('income' as const) : ('outcome' as const), isDeleted };
      });
      const total = expected.reduce((n, c) => n + c, 0);
      const transfers = Array.from({ length: 30 }, () => {
        const from = pick();
        const to = (from + 1) % 3;
        const [c, deleted] = [cents(), next() < 0.1];
        if (!deleted) { expected[from] -= c; expected[to] += c; }
        return { fromAccountId: ids[from], toAccountId: ids[to], amount: c / 100, deleted };
      });

      const balances = accounts.map((a) => accountBalance(a, entries, transfers));
      expect(balances).withContext(`seed ${seed}`).toEqual(expected.map((c) => c / 100));
      expect(Math.round(balances.reduce((n, b) => n + b, 0) * 100)).withContext(`seed ${seed}`).toBe(total);
    }
  });

  it('an account spent down to nothing shows 0.00, not -0.00', () => {
    const spent = [0.1, 0.2].map((amount) => ({ accountId: 'a', amount, type: 'outcome' as const }));
    const balance = accountBalance({ id: 'a', openingBalance: 0.3 }, spent);
    expect(Object.is(balance, 0)).toBeTrue();
  });
});
