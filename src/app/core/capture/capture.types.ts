export type CaptureState = 'pending' | 'accepted' | 'dismissed';
export type CaptureOrigin = 'notification' | 'sms' | 'share' | 'shortcut' | 'receipt' | 'voice';

/** One detected payment waiting for the person's review. Stays on this device. */
export interface CaptureItem {
  id: string;
  ownerUserId: string;
  origin: CaptureOrigin;
  /** Stable hash of what was detected; the same message never creates two items. */
  fingerprint: string;
  amount: number;
  currency: string;
  type: 'income' | 'outcome';
  /** Merchant or counterparty text, if the message had one. */
  title?: string;
  /** When the payment happened (ISO). */
  occurredAt: string;
  accountId?: string | null;
  /** The bank's own reference for the payment, when the message has one. */
  reference?: string;
  /** Last 4 digits of the card or account the message named. */
  last4?: string;
  /** purchase, transfer, atm (cash taken out, which is a move to cash and not spending), or card_payment (paying off a credit card). */
  kind?: 'purchase' | 'transfer' | 'atm' | 'card_payment';
  /** Balance the bank quoted after this payment, when the message had one. */
  balance?: number;
  /** What a credit card still had after this payment, in the card's own currency. */
  available?: number;
  /** Sender or app the message came from. */
  sender?: string;
  state: CaptureState;
  /** Recorded without asking, because the merchant had earned the person's trust. */
  auto?: boolean;
  /** The expense an automatic record created (so it can be taken back). */
  expenseId?: string;
  expenseClientId?: string;
  /** The person took the automatic record back. */
  undone?: boolean;
  createdAt: string;
}

export type NewCapture = Omit<CaptureItem, 'id' | 'ownerUserId' | 'fingerprint' | 'state' | 'createdAt'> & {
  /** Raw message text, used only to build the fingerprint; never stored. */
  rawText?: string;
};
