import { Account } from '../accounts/account.types';
import { pickDefaultAccount } from './default-account';

const acc = (id: string, extra: Partial<Account> = {}): Account => ({
  id, ownerUserId: 'u', name: id, kind: 'bank', currency: 'EGP', openingBalance: 0, isArchived: false, updatedAt: '2026-12-01T00:00:00Z', synced: 1, ...extra,
});
const e = (accountId: string | null, day: number, extra: object = {}) => ({ accountId, amount: 1, type: 'outcome' as const, date: new Date(2026, 11, day), ...extra });

describe('pickDefaultAccount', () => {
  it('is the only account when there is just one', () => {
    expect(pickDefaultAccount([acc('a')], [])).toBe('a');
  });

  it('is the account of the most recent record when there are several', () => {
    expect(pickDefaultAccount([acc('a'), acc('b')], [e('a', 3), e('b', 9), e('a', 5)])).toBe('b');
  });

  it('ignores deleted records, records with no account and accounts that are gone', () => {
    const accounts = [acc('a'), acc('b'), acc('old', { isArchived: true })];
    expect(pickDefaultAccount(accounts, [e('a', 3), e('b', 9, { isDeleted: true }), e(null, 20), e('old', 25)])).toBe('a');
  });

  it('is null when nothing points to one account', () => {
    expect(pickDefaultAccount([acc('a'), acc('b')], [])).toBeNull();
    expect(pickDefaultAccount([], [e('a', 1)])).toBeNull();
  });

  it('does not count an archived account as the only one', () => {
    expect(pickDefaultAccount([acc('a', { isArchived: true }), acc('b')], [])).toBe('b');
  });
});
