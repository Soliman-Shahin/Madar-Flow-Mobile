import { CaptureItem } from './capture.types';

export interface TransferPair {
  out: CaptureItem;
  in: CaptureItem;
  /** Minutes between the two messages. */
  gapMinutes: number;
}

/** Two messages for one move of money arrive within a few minutes of each other. */
const MAX_GAP_MS = 10 * 60 * 1000;

/**
 * Finds waiting payments that look like one transfer between the person's own
 * accounts: money out of one place and the same amount, in the same currency,
 * into another a few minutes apart. Each message belongs to at most one pair,
 * the closest in time first. Cash withdrawals are handled on their own, and two
 * messages that name the same account cannot be a transfer between accounts.
 */
export function findTransferPairs(items: CaptureItem[]): TransferPair[] {
  const outs = items.filter((i) => i.type === 'outcome' && i.kind !== 'atm');
  const ins = items.filter((i) => i.type === 'income');
  const candidates: TransferPair[] = [];
  for (const o of outs) {
    for (const i of ins) {
      if (o.currency !== i.currency || Math.round(o.amount * 100) !== Math.round(i.amount * 100)) continue;
      if (o.accountId && i.accountId && o.accountId === i.accountId) continue;
      const gap = Math.abs(new Date(o.occurredAt).getTime() - new Date(i.occurredAt).getTime());
      if (!(gap <= MAX_GAP_MS)) continue;
      candidates.push({ out: o, in: i, gapMinutes: Math.round(gap / 60000) });
    }
  }
  candidates.sort((a, b) => a.gapMinutes - b.gapMinutes);
  const used = new Set<string>();
  const pairs: TransferPair[] = [];
  for (const c of candidates) {
    if (used.has(c.out.id) || used.has(c.in.id)) continue;
    used.add(c.out.id);
    used.add(c.in.id);
    pairs.push(c);
  }
  return pairs;
}
