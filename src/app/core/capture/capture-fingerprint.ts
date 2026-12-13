import { NewCapture } from './capture.types';

/** Same payment seen twice (two notifications, or a notification and an SMS) lands in the same 5-minute window. */
const WINDOW_MS = 5 * 60 * 1000;

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Stable key for a detected payment: amount, direction, account/sender and time window. */
export function captureFingerprint(c: Pick<NewCapture, 'amount' | 'currency' | 'type' | 'occurredAt' | 'accountId' | 'sender' | 'reference'>): string {
  // a bank reference is unique to the payment: no time window needed, and two
  // real payments of the same amount are never mistaken for one
  if (c.reference) return hash(['ref', c.sender?.split(' ')[0]?.toLowerCase() ?? '', c.reference].join('|'));
  const bucket = Math.floor(new Date(c.occurredAt).getTime() / WINDOW_MS);
  const who = c.accountId ?? (c.sender ?? '').toLowerCase().trim();
  return hash([c.type, c.currency.toUpperCase(), Math.round(c.amount * 100), who, bucket].join('|'));
}
