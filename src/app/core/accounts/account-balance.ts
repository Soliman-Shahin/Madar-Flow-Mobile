import { Account } from './account.types';

/** The part of a transaction a balance needs. */
export interface BalanceEntry {
  accountId?: string | null;
  amount: number;
  /** 'income' adds, 'outcome' subtracts. */
  type: 'income' | 'outcome';
  isDeleted?: boolean;
  /** When it happened; lets a balance be worked out as of a moment. */
  date?: string | number | Date;
}

/** Money moved between accounts. */
export interface BalanceTransfer {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  deleted?: boolean;
  date?: string;
}

/**
 * Clears floating-point noise. Three decimals by default, the most any currency uses; pass the
 * currency's own for a converted or multiplied figure. `+ 0` turns -0 into 0 (it would show as "-0.00").
 */
export const roundMoney = (n: number, decimals = 3): number => Math.round(n * 10 ** decimals) / 10 ** decimals + 0;

/** Opening balance plus income minus outcome for one account. */
export function accountBalance(account: Pick<Account, 'id' | 'openingBalance'>, entries: BalanceEntry[], transfers: BalanceTransfer[] = []): number {
  let total = account.openingBalance;
  for (const e of entries) {
    if (e.isDeleted || e.accountId !== account.id) continue;
    total += e.type === 'income' ? e.amount : -e.amount;
  }
  for (const t of transfers) {
    if (t.deleted) continue;
    if (t.toAccountId === account.id) total += t.amount;
    if (t.fromAccountId === account.id) total -= t.amount;
  }
  return roundMoney(total);
}

/** Total across accounts that share a currency (other currencies are not mixed in). */
export function totalInCurrency(accounts: Account[], entries: BalanceEntry[], currency: string, transfers: BalanceTransfer[] = []): number {
  return roundMoney(
    accounts
      .filter((a) => !a.deleted && !a.isArchived && a.currency === currency)
      .reduce((sum, a) => sum + accountBalance(a, entries, transfers), 0)
  );
}
