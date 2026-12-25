import { Account } from '../accounts/account.types';
import { VaultAsset } from '../vault/vault.types';
import { buildMoneyPicture } from './money-picture';

const now = new Date(2026, 11, 14, 12);
const acc = (id: string, kind: Account['kind'], opening: number, currency = 'EGP', extra: Partial<Account> = {}): Account => ({
  id, ownerUserId: 'u', name: id, kind, currency, openingBalance: opening, isArchived: false, updatedAt: '2026-12-01T00:00:00Z', synced: 1, ...extra,
});
const other = (id: string, value: number, extra: Partial<VaultAsset> = {}): VaultAsset => ({
  id, ownerUserId: 'u', type: 'other', name: id, status: 'held', purchasedAt: '2026-01-01', cost: { amount: value, currency: 'EGP' },
  details: { currentValue: value } as any, updatedAt: '2026-12-01T00:00:00Z', synced: 1, ...extra,
});
const base = { currency: 'EGP', entries: [], transfers: [], unlinked: { count: 0, net: 0 }, assets: [] as VaultAsset[], prices: null, override: null, now };

describe('buildMoneyPicture', () => {
  it('adds up the accounts in the person\'s currency, split into cash and the rest', () => {
    const p = buildMoneyPicture({ ...base, accounts: [acc('cash', 'cash', 500), acc('bank', 'bank', 9000), acc('card', 'card', -250)] });
    expect(p.accountsTotal).toBe(9250);
    expect(p.cashTotal).toBe(500);
    expect(p.bankTotal).toBe(8750);
    expect(p.netWorth).toBeNull();
    expect(p.assets).toBeNull();
  });

  it('counts records and transfers in each balance, and this month\'s flow', () => {
    const p = buildMoneyPicture({
      ...base,
      accounts: [acc('bank', 'bank', 1000), acc('cash', 'cash', 0)],
      entries: [
        { accountId: 'bank', amount: 200, type: 'outcome', date: new Date(2026, 11, 3) },
        { accountId: 'bank', amount: 3000, type: 'income', date: new Date(2026, 10, 28) },
      ],
      transfers: [{ fromAccountId: 'bank', toAccountId: 'cash', amount: 400, date: '2026-12-05T10:00:00Z' }],
    });
    const bank = p.accounts.find((l) => l.account.id === 'bank')!;
    expect(bank.balance).toBe(3400);
    expect(bank.month).toEqual({ income: 0, spent: 200 });
    expect(p.accounts.find((l) => l.account.id === 'cash')!.balance).toBe(400);
    expect(p.accountsTotal).toBe(3800);
  });

  it('keeps no more decimals of the assets than the currency shows', () => {
    const p = buildMoneyPicture({ ...base, accounts: [acc('bank', 'bank', 100)], assets: [other('watch', 10.305)] });
    expect([p.assets!.value, p.netWorth]).toEqual([10.31, 110.31]);
    const kwd = buildMoneyPicture({ ...base, currency: 'KWD', accounts: [], assets: [other('watch', 10.305, { cost: { amount: 10.305, currency: 'KWD' } })] });
    expect(kwd.assets!.value).toBe(10.305);
  });

  it('keeps other currencies apart and never adds them in', () => {
    const p = buildMoneyPicture({ ...base, accounts: [acc('bank', 'bank', 1000), acc('usd', 'bank', 50, 'USD'), acc('usd2', 'cash', 25.5, 'USD')] });
    expect(p.accountsTotal).toBe(1000);
    expect(p.otherCurrencies).toEqual([{ currency: 'USD', total: 75.5 }]);
  });

  it('still knows what an archived account holds, though it is not in the total', () => {
    const p = buildMoneyPicture({
      ...base,
      accounts: [acc('a', 'bank', 100), acc('old', 'bank', 0, 'EGP', { isArchived: true })],
      entries: [{ accountId: 'old', amount: 500, type: 'income', date: new Date(2026, 11, 2) }],
    });
    expect(p.balances['old']).toBe(500);
    expect(p.accountsTotal).toBe(100);
  });

  it('leaves archived and deleted accounts out', () => {
    const p = buildMoneyPicture({ ...base, accounts: [acc('a', 'bank', 100), acc('b', 'bank', 900, 'EGP', { isArchived: true }), acc('c', 'bank', 900, 'EGP', { deleted: true })] });
    expect(p.accounts.length).toBe(1);
    expect(p.accountsTotal).toBe(100);
  });

  it('adds the vault as assets, and the net worth is both together', () => {
    const p = buildMoneyPicture({ ...base, accounts: [acc('bank', 'bank', 1000)], assets: [other('car', 50000), other('sold', 999, { status: 'sold' }), other('gone', 999, { deleted: true })] });
    expect(p.assets).toEqual({ value: 50000, skipped: 0, count: 1 });
    expect(p.netWorth).toBe(51000);
  });

  it('says how many assets could not be priced instead of guessing', () => {
    const gold: VaultAsset = { ...other('gold', 1), type: 'gold', details: { grams: 10, karat: 21 } as any };
    const p = buildMoneyPicture({ ...base, accounts: [acc('bank', 'bank', 100)], assets: [gold] });
    expect(p.assets?.skipped).toBe(1);
    expect(p.assets?.value).toBe(0);
  });

  it('passes the unlinked records on as they are', () => {
    const p = buildMoneyPicture({ ...base, accounts: [], unlinked: { count: 44, net: -1200.5 } });
    expect(p.unlinked).toEqual({ count: 44, net: -1200.5 });
    expect(p.accountsTotal).toBe(0);
  });
});
