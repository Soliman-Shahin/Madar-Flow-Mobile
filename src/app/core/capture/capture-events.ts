import { CaptureItem } from './capture.types';

/**
 * One thing that happened, however many messages told us about it. A transfer
 * from one bank to another produces a message at each bank and often a wallet
 * notification too; they are one event with several sources.
 */
export interface CaptureEvent {
  /** Stable while the same items wait: the id of the earliest item. */
  id: string;
  kind: 'transfer' | 'income' | 'outcome' | 'atm';
  amount: number;
  currency: string;
  occurredAt: string;
  /** Every message that is part of this event, earliest first. All are kept as evidence. */
  items: CaptureItem[];
  /** The message that says money left, for a transfer. Paying a credit card may come with only one of the two. */
  out?: CaptureItem;
  /** The message that says money arrived, for a transfer. */
  in?: CaptureItem;
  /** The message that stands for the event when it is added as a single transaction. */
  main: CaptureItem;
}

/** Messages about one event arrive within a few minutes of each other. */
const WINDOW_MS = 10 * 60 * 1000;

const cents = (n: number) => Math.round(n * 100);
const at = (i: CaptureItem) => new Date(i.occurredAt).getTime();

/** A bank sends one message per payment, so two from it about the same card and direction are two payments, however alike. */
export const separatePayments = (a: CaptureItem, b: CaptureItem) => !!a.last4 && !!b.last4 && a.sender === b.sender && a.type === b.type;

/** Messages from a bank carry the card digits; a generic app notification does not. */
const strength = (i: CaptureItem) => (i.last4 ? 2 : i.kind ? 1 : 0);

/**
 * Collapses waiting messages about the same event into one. Messages join when
 * they have the same amount and currency and fall within 10 minutes of one
 * another. A group with money out and money in is a transfer; otherwise it is
 * a payment or a deposit. Cash withdrawals are never merged. `split` lists
 * event ids the person asked to keep apart: those come back as single messages,
 * and a credit card payment among them as plain money in or out.
 */
export function groupCaptureEvents(items: CaptureItem[], split: Set<string> = new Set()): CaptureEvent[] {
  const sorted = [...items].sort((a, b) => at(a) - at(b));
  const groups: CaptureItem[][] = [];
  for (const item of sorted) {
    const target =
      item.kind === 'atm'
        ? undefined
        : groups.find(
            (g) =>
              g[0].kind !== 'atm' &&
              g[0].currency === item.currency &&
              cents(g[0].amount) === cents(item.amount) &&
              g.some((m) => Math.abs(at(m) - at(item)) <= WINDOW_MS) &&
              !g.some((m) => separatePayments(m, item))
          );
    if (target) target.push(item);
    else groups.push([item]);
  }
  const events: CaptureEvent[] = [];
  for (const g of groups) {
    if (split.has(g[0].id)) {
      for (const single of g) events.push(toEvent([single], true));
      continue;
    }
    events.push(toEvent(g));
  }
  return events;
}

function toEvent(g: CaptureItem[], apart = false): CaptureEvent {
  const first = g[0];
  const outs = g.filter((i) => i.type === 'outcome');
  const ins = g.filter((i) => i.type === 'income');
  const best = (list: CaptureItem[]): CaptureItem | undefined => [...list].sort((a, b) => strength(b) - strength(a) || at(a) - at(b))[0];
  const base = { id: first.id, amount: first.amount, currency: first.currency, occurredAt: first.occurredAt, items: g };
  if (first.kind === 'atm') return { ...base, kind: 'atm', main: first };
  if ((outs.length && ins.length) || (!apart && g.some((i) => i.kind === 'card_payment'))) {
    const out = best(outs);
    const inn = best(ins);
    return { ...base, kind: 'transfer', out, in: inn, main: (out ?? inn)! };
  }
  return { ...base, kind: ins.length ? 'income' : 'outcome', main: best(g)! };
}
