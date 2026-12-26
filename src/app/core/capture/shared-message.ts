import { Account } from '../accounts/account.types';
import { parseGenericPayment } from './generic-payment-parser';
import { KNOWN_SENDERS, ParsedPayment, parseBankMessage } from './bank-message-parser';

/** A shared message carries no sender, so every known bank's rules are tried. */
export function parseSharedText(text: string, senderHint?: string, fromNotification = false): ParsedPayment | null {
  if (senderHint) {
    const hit = parseBankMessage(senderHint, text);
    if (hit) return hit;
  }
  // A notification can come from any app the person chose, so it cannot be trusted to be a
  // particular bank: trying every bank's rules on it would let any app pass as that bank.
  for (const sender of fromNotification ? [] : KNOWN_SENDERS) {
    const hit = parseBankMessage(sender, text);
    if (hit) return hit;
  }
  // no bank-specific rule fits: read the amount, currency and direction from the words
  const generic = parseGenericPayment(text);
  if (generic) {
    return { sender: (senderHint ?? 'APP').toUpperCase(), kind: generic.cardPayment ? 'card_payment' : 'purchase', generic: true, type: generic.type, amount: generic.amount, currency: generic.currency, occurredAt: new Date().toISOString() };
  }
  return null;
}

/**
 * The account a payment belongs to: the one whose hints list the card/account
 * digits (and, when the hints name senders, the same bank). Null when none or
 * more than one matches, so the person picks instead of the app guessing.
 */
export function matchAccount(accounts: Account[], p: Pick<ParsedPayment, 'sender' | 'last4' | 'currency'>): Account | null {
  const live = accounts.filter((a) => !a.deleted && !a.isArchived && a.currency === p.currency);
  const byDigits = p.last4 ? live.filter((a) => a.matchHints?.last4?.includes(p.last4!)) : [];
  if (byDigits.length === 1) return byDigits[0];
  if (byDigits.length > 1) return null;
  const bySender = live.filter((a) => a.matchHints?.senderIds?.some((s) => s.toUpperCase() === p.sender) && !a.matchHints?.last4?.length);
  return bySender.length === 1 ? bySender[0] : null;
}
