import { roundMoney } from '../accounts/account-balance';

export type BudgetLevel = 'ok' | 'warn' | 'over';

/** From here on the person is told they are close to the limit. */
export const WARN_AT = 0.8;

export function budgetLevel(spent: number, limit: number): BudgetLevel {
  if (!(limit > 0)) return 'ok';
  if (spent >= limit) return 'over';
  return spent >= limit * WARN_AT ? 'warn' : 'ok';
}

const RANK: Record<BudgetLevel, number> = { ok: 0, warn: 1, over: 2 };

/** True when `now` is a worse level than `before` (so a new alert is due, once). */
export function worsened(before: BudgetLevel | undefined, now: BudgetLevel): boolean {
  return RANK[now] > RANK[before ?? 'ok'];
}

interface RawCategory {
  _id?: string;
  _clientId?: string;
  type?: string;
  _isDeleted?: boolean;
}
interface RawExpense {
  amount?: number | string;
  category?: RawCategory | string | null;
  date?: Date | string;
  _isDeleted?: boolean;
}

/** Everything spent in the month, whatever the category. */
export function totalOf(byCategory: Record<string, number>): number {
  return roundMoney(Object.values(byCategory).reduce((n, v) => n + v, 0));
}

/** `YYYY-MM` in local time. */
export function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Spending per category in the month `now` falls in. Income categories and deleted
 * records are left out; a category is keyed by whichever id the record carries.
 */
export function monthSpentByCategory(expenses: RawExpense[], categories: RawCategory[], now: Date = new Date()): Record<string, number> {
  const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  const byId = new Map<string, RawCategory>();
  for (const c of categories) {
    if (c._isDeleted) continue;
    if (c._id) byId.set(String(c._id), c);
    if (c._clientId) byId.set(String(c._clientId), c);
  }
  const out: Record<string, number> = {};
  for (const e of expenses) {
    if (e._isDeleted) continue;
    const at = e.date ? new Date(e.date).getTime() : NaN;
    const amount = Number(e.amount);
    if (!Number.isFinite(at) || !Number.isFinite(amount) || at < from || at >= to) continue;
    const ref = e.category;
    const cat = ref && typeof ref === 'object' ? ref : byId.get(String(ref ?? ''));
    if (!cat || cat.type === 'income') continue;
    const id = String(cat._id ?? cat._clientId ?? '');
    if (!id) continue;
    out[id] = roundMoney((out[id] ?? 0) + amount);
  }
  return out;
}

/** How the budgets stand, for a one-line summary: how many are set, and how many are close or over. */
export function budgetSummary(
  limits: { overall: number | null; byCategory: Record<string, number> },
  spentByCategory: Record<string, number>
): { set: number; atRisk: number } {
  let set = 0;
  let atRisk = 0;
  const check = (limit: number, spent: number) => {
    set++;
    if (budgetLevel(spent, limit) !== 'ok') atRisk++;
  };
  if (limits.overall) check(limits.overall, totalOf(spentByCategory));
  for (const [id, limit] of Object.entries(limits.byCategory)) check(limit, spentByCategory[id] ?? 0);
  return { set, atRisk };
}
