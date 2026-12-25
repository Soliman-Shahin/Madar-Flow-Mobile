import { roundMoney } from './account-balance';

/** One income listed in the profile. */
export interface ListedIncome {
  label?: string;
  amount?: number;
}

/** Labels are compared without case or surrounding spaces. */
export const normalizeIncomeLabel = (label: string | undefined | null): string => (label ?? '').trim().toLowerCase();

/**
 * What the profile adds to a month's income on top of the real transactions.
 *
 * A listed income stands for money that is expected. Once a deposit named
 * after it has been recorded as an income transaction this month, that
 * transaction already counts in the totals, so the listed amount must not be
 * added a second time: the real amount replaces the expected one.
 */
export function expectedIncomeNotYetReceived(listed: ListedIncome[], receivedLabels: Set<string> | undefined): number {
  return listed.reduce((sum, item) => {
    const amount = Number(item?.amount) || 0;
    if (receivedLabels && receivedLabels.has(normalizeIncomeLabel(item?.label))) return sum;
    return sum + amount;
  }, 0);
}

interface RawCategory {
  _id?: string;
  _clientId?: string;
  type?: string;
}
interface RawRecord {
  description?: string;
  amount?: number | string;
  category?: RawCategory | string | null;
  date?: Date | string;
  _isDeleted?: boolean;
}

/**
 * What has been deposited this month under each listed income's name: income-type records
 * dated in the month `now` falls in, summed by their normalised description.
 */
export function receivedThisMonth(records: RawRecord[], categories: RawCategory[], now: Date = new Date()): Map<string, number> {
  const types = new Map<string, string>();
  for (const c of categories) {
    if (c._id) types.set(String(c._id), String(c.type ?? ''));
    if (c._clientId) types.set(String(c._clientId), String(c.type ?? ''));
  }
  const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  const out = new Map<string, number>();
  for (const r of records) {
    const ref = r.category;
    const id = ref && typeof ref === 'object' ? ref._id ?? ref._clientId : ref;
    const type = ref && typeof ref === 'object' && ref.type ? ref.type : types.get(String(id ?? ''));
    const at = r.date ? new Date(r.date).getTime() : NaN;
    const key = normalizeIncomeLabel(r.description);
    if (r._isDeleted || type !== 'income' || !key || !(at >= from && at < to)) continue;
    out.set(key, roundMoney((out.get(key) ?? 0) + (Number(r.amount) || 0)));
  }
  return out;
}
