import { Account } from './account.types';
import { BalanceEntry, BalanceTransfer, accountBalance, roundMoney } from './account-balance';

export interface BalanceGap {
  accountId: string;
  /** What the bank said the balance was. */
  reported: number;
  /** What the app adds up to at the moment the bank quoted it. */
  expected: number;
  /** reported - expected. Negative: money left that was never recorded. */
  gap: number;
  /** When the bank quoted it (ISO). */
  at: string;
  /** Where the quote came from; a text message's sender is not confirmed. */
  source: 'manual' | 'notification' | 'sms';
}

/** Differences smaller than this are rounding, not missing money. */
export const GAP_TOLERANCE = 0.5;

const time = (d?: string | number | Date | null): number | null => {
  if (d === undefined || d === null) return null;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? t : null;
};

/**
 * Compares the balance a bank message quoted with what the app's own records add up to
 * at that same moment (later records are not held against it). Null when there is nothing
 * to compare or the two agree.
 */
export function balanceGap(
  account: Account,
  entries: (BalanceEntry & { date?: string | number | Date })[],
  transfers: (BalanceTransfer & { date?: string })[] = []
): BalanceGap | null {
  const r = account.reportedBalance;
  // a card's message quotes what is still available, not the debt the account holds
  if (!r || account.deleted || account.kind === 'card') return null;
  const at = time(r.at);
  if (at === null) return null;
  const upTo = <T extends { date?: string | number | Date }>(rows: T[]) =>
    rows.filter((x) => {
      const t = time(x.date);
      return t === null || t <= at;
    });
  const expected = accountBalance(account, upTo(entries), upTo(transfers));
  const gap = roundMoney(r.amount - expected);
  if (Math.abs(gap) < GAP_TOLERANCE) return null;
  return { accountId: account.id, reported: r.amount, expected, gap, at: r.at, source: r.source };
}
