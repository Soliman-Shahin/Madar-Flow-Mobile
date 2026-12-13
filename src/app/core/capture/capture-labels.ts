import { CaptureItem, CaptureOrigin } from './capture.types';

const SMALL = /^[A-Z]{2,4}$/;
/** Plain words that look like acronyms when written in capitals. */
const WORDS = new Set(['BANK', 'PAY', 'CASH', 'WALLET', 'CARD', 'MOBILE']);

/**
 * A name a person recognises for where a message came from: the bank for a
 * bank message ("Faisal Bank", "CIB"), the app's own name for a notification.
 */
export function sourceName(item: CaptureItem): string {
  const sender = (item.sender ?? '').trim();
  const isPackage = sender.includes('.');
  if (!isPackage && sender) {
    const bank = sender.replace(/\s+\d{3,}$/, '').trim();
    return bank
      .split(/\s+/)
      .map((w) => (SMALL.test(w) && !WORDS.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()))
      .join(' ');
  }
  return item.title?.trim() || (isPackage ? sender.split('.').pop()! : '') || '';
}

/** How the message reached the app, as a key for the translations. */
export function originKey(origin: CaptureOrigin): string {
  switch (origin) {
    case 'notification':
      return 'CAPTURE.ORIGIN_NOTIFICATION';
    case 'share':
    case 'shortcut':
      return 'CAPTURE.ORIGIN_SHARED';
    default:
      return 'CAPTURE.ORIGIN_OTHER';
  }
}
