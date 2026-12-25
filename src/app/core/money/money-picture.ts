import { Account } from '../accounts/account.types';
import { AccountFlow, monthFlowByAccount } from '../accounts/account-flow';
import { BalanceEntry, BalanceTransfer, accountBalance, roundMoney } from '../accounts/account-balance';
import { GoldPriceOverride, totals } from '../vault/vault-valuation';
import { MarketPrices, VaultAsset } from '../vault/vault.types';
import { moneyDecimals } from 'src/app/shared/utils/currencies';

/** One account with what it holds now and what moved through it this month. */
export interface AccountLine {
  account: Account;
  balance: number;
  month: AccountFlow;
}

/** Records that belong to no account (made before accounts existed, or left unlinked). */
export interface Unlinked {
  count: number;
  /** Income minus spending of those records. */
  net: number;
}

export interface AssetsLine {
  /** What the held items are worth in the base currency. */
  value: number;
  /** Items left out because a price is missing. */
  skipped: number;
  /** Items held (not sold, not deleted). */
  count: number;
}

/**
 * Everything the app says about "how much do I have", worked out once, in one place:
 * the accounts and what is in each, what the vault is worth, and the two together.
 * The Home screen, the accounts screen and the budgets all read this, so they cannot
 * disagree.
 */
export interface MoneyPicture {
  /** The currency of the totals: the person's own. */
  currency: string;
  /** Live accounts (not archived, not deleted), in the order they are kept. */
  accounts: AccountLine[];
  /** What every account that still exists holds, archived ones included (they are still listed). */
  balances: Record<string, number>;
  /** Accounts in `currency`: the sum of their balances. */
  accountsTotal: number;
  cashTotal: number;
  /** Banks, cards and wallets in `currency`. */
  bankTotal: number;
  /** Accounts in other currencies, shown apart and never added in. */
  otherCurrencies: { currency: string; total: number }[];
  unlinked: Unlinked;
  /** Null until the vault has been read (or when it is empty). */
  assets: AssetsLine | null;
  /** Accounts plus assets; null when there are no assets to add. */
  netWorth: number | null;
}

export interface MoneyInput {
  currency: string;
  accounts: Account[];
  entries: (BalanceEntry & { date?: string | number | Date })[];
  transfers: (BalanceTransfer & { date?: string })[];
  /** Records to count as unlinked: the live ones with no account. */
  unlinked: Unlinked;
  assets: VaultAsset[];
  prices: MarketPrices | null;
  override: GoldPriceOverride | null;
  now?: Date;
}

export function buildMoneyPicture(i: MoneyInput): MoneyPicture {
  const now = i.now ?? new Date();
  const existing = i.accounts.filter((a) => !a.deleted);
  const live = existing.filter((a) => !a.isArchived);
  const flows = monthFlowByAccount(i.entries, now);
  const accounts: AccountLine[] = live.map((account) => ({
    account,
    balance: accountBalance(account, i.entries, i.transfers),
    month: flows[account.id] ?? { income: 0, spent: 0 },
  }));

  const inBase = accounts.filter((l) => l.account.currency === i.currency);
  const sum = (ls: AccountLine[]) => roundMoney(ls.reduce((n, l) => n + l.balance, 0));
  const accountsTotal = sum(inBase);

  const others = new Map<string, number>();
  for (const l of accounts) {
    if (l.account.currency === i.currency) continue;
    others.set(l.account.currency, (others.get(l.account.currency) ?? 0) + l.balance);
  }

  const held = i.assets.filter((a) => !a.deleted && a.status !== 'sold');
  let assets: AssetsLine | null = null;
  if (held.length) {
    const t = totals(i.assets, i.currency, i.prices, i.override, now);
    // to the currency's own decimals: half a piastre left here is shown up in one place and down in another
    assets = { value: roundMoney(t.value, moneyDecimals(i.currency)), skipped: t.skipped, count: held.length };
  }

  return {
    currency: i.currency,
    accounts,
    balances: Object.fromEntries(existing.map((a) => [a.id, accountBalance(a, i.entries, i.transfers)])),
    accountsTotal,
    cashTotal: sum(inBase.filter((l) => l.account.kind === 'cash')),
    bankTotal: sum(inBase.filter((l) => l.account.kind !== 'cash')),
    otherCurrencies: [...others.entries()].map(([currency, total]) => ({ currency, total: roundMoney(total) })),
    unlinked: i.unlinked,
    assets,
    netWorth: assets ? roundMoney(accountsTotal + assets.value) : null,
  };
}
