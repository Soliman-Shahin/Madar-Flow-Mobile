import { Account } from './account.types';

/** The part of a transaction a balance needs. */
export interface BalanceEntry {
  accountId?: string | null;
  amount: number;
  /** 'income' adds, 'outcome' subtracts. */
  type: 'income' | 'outcome';
  isDeleted?: boolean;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Opening balance plus income minus outcome for one account. */
export function accountBalance(account: Pick<Account, 'id' | 'openingBalance'>, entries: BalanceEntry[]): number {
  let total = account.openingBalance;
  for (const e of entries) {
    if (e.isDeleted || e.accountId !== account.id) continue;
    total += e.type === 'income' ? e.amount : -e.amount;
  }
  return round(total);
}

/** Total across accounts that share a currency (other currencies are not mixed in). */
export function totalInCurrency(accounts: Account[], entries: BalanceEntry[], currency: string): number {
  return round(
    accounts
      .filter((a) => !a.deleted && !a.isArchived && a.currency === currency)
      .reduce((sum, a) => sum + accountBalance(a, entries), 0)
  );
}
