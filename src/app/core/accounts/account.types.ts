/** The most the server takes for a balance or a transfer; above it the row would never be sent. */
export const MAX_AMOUNT = 1_000_000_000;

export type AccountKind = 'cash' | 'bank' | 'wallet' | 'card' | 'other';

/** One place the person keeps money. `id` is also the server's clientId. */
export interface Account {
  id: string;
  ownerUserId: string;
  name: string;
  kind: AccountKind;
  /** ISO 4217, upper case. One currency per account. */
  currency: string;
  /** Balance before the first recorded transaction; may be negative (credit card). */
  openingBalance: number;
  icon?: string;
  color?: string;
  /** Last balance quoted by the bank (used for reconciliation later). */
  reportedBalance?: { amount: number; at: string; source: 'manual' | 'notification' | 'sms' };
  /** Hints used to match bank messages to this account. */
  matchHints?: { senderIds?: string[]; last4?: string[] };
  isArchived: boolean;
  deleted?: boolean;
  /** The account's plan allowance was full when this was sent, so it exists on this phone only. */
  limited?: boolean;
  /** ISO time of the last edit; the newer copy wins when synced. */
  updatedAt: string;
  /** 1 once the account has this version. */
  synced: 0 | 1;
}

export interface AccountUsage {
  used: number;
  /** null = unlimited */
  limit: number | null;
}
