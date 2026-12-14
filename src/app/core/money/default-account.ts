import { Account } from '../accounts/account.types';
import { BalanceEntry } from '../accounts/account-balance';

/**
 * The account a new record should start on, so the person does not have to choose it every time:
 * the only live account when there is one, otherwise the one used by the most recent record.
 * Null when nothing points to a single account.
 */
export function pickDefaultAccount(
  accounts: Account[],
  entries: (BalanceEntry & { date?: string | number | Date })[]
): string | null {
  const live = accounts.filter((a) => !a.deleted && !a.isArchived);
  if (live.length === 1) return live[0].id;
  const ids = new Set(live.map((a) => a.id));
  let best: { id: string; at: number } | null = null;
  for (const e of entries) {
    if (e.isDeleted || !e.accountId || !ids.has(e.accountId)) continue;
    const at = e.date === undefined ? NaN : new Date(e.date).getTime();
    if (!Number.isFinite(at)) continue;
    if (!best || at > best.at) best = { id: e.accountId, at };
  }
  return best?.id ?? null;
}
