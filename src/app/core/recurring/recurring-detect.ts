import { merchantKey } from 'src/app/core/capture/merchant-key';
import { roundMoney } from 'src/app/core/accounts/account-balance';

export interface RecurringItem {
  /** The merchant key; what the person dismisses. */
  key: string;
  /** A readable name: the description of the latest payment. */
  label: string;
  /** The usual amount (the middle one of the payments). */
  amount: number;
  /** When the latest payment was made (ISO). */
  last: string;
  /** When the next one is expected (ISO, local noon). */
  next: string;
  /** How many payments the pattern is based on. */
  count: number;
  categoryId?: string;
}

interface RawCategory { _id?: string; _clientId?: string; type?: string; _isDeleted?: boolean }
interface RawExpense {
  description?: string;
  amount?: number | string;
  category?: RawCategory | string | null;
  date?: Date | string;
  _isDeleted?: boolean;
}

const DAY = 86400000;
/** A payment pattern needs at least this many payments... */
export const MIN_PAYMENTS = 3;
/** ...made roughly a month apart (days between two payments)... */
const MONTH_MIN = 25;
const MONTH_MAX = 36;
/** ...for amounts within 20% of the usual one. */
const AMOUNT_SPREAD = 0.2;
/** A pattern whose next payment is this many days past is taken as ended. */
const ENDED_AFTER_DAYS = 10;

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const noon = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);

function addMonth(d: Date): Date {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(d.getDate(), last), 12);
}

/**
 * Finds payments that repeat about monthly at about the same amount (subscriptions,
 * rent, installments) from the person's own spending. A merchant needs three payments
 * on different days; one-off or irregular spending is never reported. Income
 * categories, deleted records and merchants the person dismissed are left out.
 */
export function detectRecurring(
  expenses: RawExpense[],
  categories: RawCategory[],
  now: Date = new Date(),
  dismissed: ReadonlySet<string> = new Set()
): RecurringItem[] {
  const byId = new Map<string, RawCategory>();
  for (const c of categories) {
    if (c._isDeleted) continue;
    if (c._id) byId.set(String(c._id), c);
    if (c._clientId) byId.set(String(c._clientId), c);
  }
  const groups = new Map<string, { at: Date; amount: number; label: string; cat?: string }[]>();
  for (const e of expenses) {
    if (e._isDeleted) continue;
    const key = merchantKey(e.description);
    const at = e.date ? new Date(e.date) : null;
    const amount = Number(e.amount);
    if (!key || dismissed.has(key) || !at || Number.isNaN(at.getTime()) || !(amount > 0)) continue;
    const ref = e.category;
    const cat = ref && typeof ref === 'object' ? ref : byId.get(String(ref ?? ''));
    if (cat?.type === 'income') continue;
    const list = groups.get(key) ?? [];
    list.push({ at, amount, label: String(e.description ?? '').trim(), cat: cat ? String(cat._id ?? cat._clientId ?? '') || undefined : undefined });
    groups.set(key, list);
  }

  const out: RecurringItem[] = [];
  for (const [key, list] of groups) {
    // one payment per day: a duplicate on the same day is not a second month
    const days = new Map<string, (typeof list)[number]>();
    for (const p of list) days.set(`${p.at.getFullYear()}-${p.at.getMonth()}-${p.at.getDate()}`, p);
    const rows = [...days.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
    if (rows.length < MIN_PAYMENTS) continue;
    const gaps = rows.slice(1).map((p, i) => Math.round((noon(p.at).getTime() - noon(rows[i].at).getTime()) / DAY));
    const monthly = gaps.filter((g) => g >= MONTH_MIN && g <= MONTH_MAX).length;
    if (monthly < gaps.length * 0.7 || monthly < MIN_PAYMENTS - 1) continue;
    const amount = median(rows.map((r) => r.amount));
    const steady = rows.filter((r) => Math.abs(r.amount - amount) <= amount * AMOUNT_SPREAD).length;
    if (steady < rows.length * 0.7) continue;
    const latest = rows[rows.length - 1];
    const next = addMonth(latest.at);
    if (noon(now).getTime() - next.getTime() > ENDED_AFTER_DAYS * DAY) continue;
    out.push({
      key,
      label: latest.label || key,
      amount: roundMoney(amount),
      last: noon(latest.at).toISOString(),
      next: next.toISOString(),
      count: rows.length,
      categoryId: latest.cat,
    });
  }
  return out.sort((a, b) => a.next.localeCompare(b.next));
}

/** Whole days from today to `iso` (negative when past). */
export function daysUntil(iso: string, now: Date = new Date()): number {
  return Math.round((noon(new Date(iso)).getTime() - noon(now).getTime()) / DAY);
}
