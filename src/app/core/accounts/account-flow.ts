import { BalanceEntry } from './account-balance';

export interface AccountFlow {
  income: number;
  spent: number;
}

/**
 * What came into and went out of each account in the month `now` falls in (local time).
 * Moves between the person's own accounts are not counted: they are neither income nor spending.
 */
export function monthFlowByAccount(entries: BalanceEntry[], now: Date = new Date()): Record<string, AccountFlow> {
  const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  const out: Record<string, AccountFlow> = {};
  for (const e of entries) {
    if (e.isDeleted || !e.accountId || e.date === undefined) continue;
    const at = new Date(e.date).getTime();
    if (!Number.isFinite(at) || at < from || at >= to) continue;
    const f = (out[e.accountId] ??= { income: 0, spent: 0 });
    if (e.type === 'income') f.income += e.amount;
    else f.spent += e.amount;
  }
  for (const f of Object.values(out)) {
    f.income = Math.round(f.income * 100) / 100;
    f.spent = Math.round(f.spent * 100) / 100;
  }
  return out;
}
