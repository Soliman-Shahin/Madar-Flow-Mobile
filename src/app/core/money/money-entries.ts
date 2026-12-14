import { BalanceEntry } from '../accounts/account-balance';
import { Unlinked } from './money-picture';

interface RawCategory {
  _id?: string;
  _clientId?: string;
  type?: string;
}
interface RawRecord {
  accountId?: string | null;
  amount?: number | string;
  category?: RawCategory | string | null;
  date?: Date | string;
  _isDeleted?: boolean;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Turns the stored records into what a balance needs (income adds, anything else takes away),
 * and counts the live ones that belong to no account. A record whose category cannot be
 * found counts as spending, as it always has.
 */
export function entriesFromRecords(
  records: RawRecord[],
  categories: RawCategory[]
): {
  entries: (BalanceEntry & { date?: string | number | Date })[];
  unlinked: Unlinked;
} {
  const types = new Map<string, string>();
  for (const c of categories) {
    if (c._id) types.set(String(c._id), String(c.type ?? ''));
    if (c._clientId) types.set(String(c._clientId), String(c.type ?? ''));
  }
  const entries: (BalanceEntry & { date?: string | number | Date })[] = [];
  let count = 0;
  let net = 0;
  for (const r of records) {
    const ref = r.category;
    const id = ref && typeof ref === 'object' ? ref._id ?? ref._clientId : ref;
    const type: 'income' | 'outcome' =
      (types.get(String(id ?? '')) ??
        (ref && typeof ref === 'object' ? ref.type : '')) === 'income'
        ? 'income'
        : 'outcome';
    const amount = Number(r.amount) || 0;
    entries.push({
      accountId: r.accountId,
      amount,
      type,
      isDeleted: !!r._isDeleted,
      date: r.date,
    });
    if (!r._isDeleted && !r.accountId) {
      count++;
      net += type === 'income' ? amount : -amount;
    }
  }
  return { entries, unlinked: { count, net: round(net) } };
}
