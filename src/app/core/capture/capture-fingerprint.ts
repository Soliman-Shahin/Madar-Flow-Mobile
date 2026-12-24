import { NewCapture } from './capture.types';

/** Same payment seen twice (two notifications, or a notification and an SMS) lands in the same 5-minute window. */
const WINDOW_MS = 5 * 60 * 1000;

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Stable key for a detected payment: amount, direction, sender and time. Never the account: it is linked later, and the message must stay the same one. */
export function captureFingerprint(c: Pick<NewCapture, 'amount' | 'currency' | 'type' | 'occurredAt' | 'sender' | 'reference' | 'last4' | 'balance'>): string {
  // a bank reference is unique to the payment: no time window needed, and two
  // real payments of the same amount are never mistaken for one
  if (c.reference) return hash(['ref', c.sender?.split(' ')[0]?.toLowerCase() ?? '', c.reference].join('|'));
  const what = [c.type, c.currency.toUpperCase(), Math.round(c.amount * 100), (c.sender ?? '').toLowerCase().trim()];
  // a bank's own message states the minute and the balance, so a second payment of the same amount is not the first one again
  if (c.last4) return hash(['bank', ...what, c.occurredAt, c.balance ?? ''].join('|'));
  const bucket = Math.floor(new Date(c.occurredAt).getTime() / WINDOW_MS);
  return hash([...what, bucket].join('|'));
}
