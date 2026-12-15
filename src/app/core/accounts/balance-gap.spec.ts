import { Account } from './account.types';
import { balanceGap } from './balance-gap';

const acc = (extra: Partial<Account> = {}): Account => ({
  id: 'a1', ownerUserId: 'u', name: 'CIB', kind: 'bank', currency: 'EGP', openingBalance: 1000,
  isArchived: false, updatedAt: '2026-12-01T00:00:00Z', synced: 1,
  reportedBalance: { amount: 700, at: '2026-12-10T12:00:00Z', source: 'sms' }, ...extra,
});

describe('balanceGap', () => {
  it('is null when nothing was reported', () => {
    expect(balanceGap(acc({ reportedBalance: undefined }), [])).toBeNull();
  });

  it('is null when the records agree with the bank', () => {
    const e = [{ accountId: 'a1', amount: 300, type: 'outcome' as const, date: '2026-12-10T11:00:00Z' }];
    expect(balanceGap(acc(), e)).toBeNull();
  });

  it('reports money that left but was never recorded', () => {
    const g = balanceGap(acc(), [{ accountId: 'a1', amount: 100, type: 'outcome', date: '2026-12-10T11:00:00Z' }]);
    expect(g).toEqual(jasmine.objectContaining({ reported: 700, expected: 900, gap: -200 }));
  });

  it('does not hold records made after the quoted moment against the bank', () => {
    const g = balanceGap(acc(), [
      { accountId: 'a1', amount: 300, type: 'outcome', date: '2026-12-10T11:00:00Z' },
      { accountId: 'a1', amount: 50, type: 'outcome', date: '2026-12-11T09:00:00Z' },
    ]);
    expect(g).toBeNull();
  });

  it('counts transfers up to that moment', () => {
    const g = balanceGap(acc(), [], [{ fromAccountId: 'a1', toAccountId: 'a2', amount: 300, date: '2026-12-10T10:00:00Z' }]);
    expect(g).toBeNull();
  });

  it('ignores rounding noise', () => {
    const g = balanceGap(acc({ reportedBalance: { amount: 700.2, at: '2026-12-10T12:00:00Z', source: 'sms' } }), [
      { accountId: 'a1', amount: 300, type: 'outcome', date: '2026-12-10T11:00:00Z' },
    ]);
    expect(g).toBeNull();
  });

  it("says where the quoted balance came from", () => {
    const e = [{ accountId: "a1", amount: 100, type: "outcome" as const, date: "2026-12-10T11:00:00Z" }];
    expect(balanceGap(acc(), e)?.source).toBe("sms");
    expect(balanceGap(acc({ reportedBalance: { amount: 700, at: "2026-12-10T12:00:00Z", source: "notification" } }), e)?.source).toBe("notification");
  });
});
