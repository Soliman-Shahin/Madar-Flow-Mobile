/** Money moved between two of the person's accounts. `id` is also the server's clientId. */
export interface Transfer {
  id: string;
  ownerUserId: string;
  fromAccountId: string;
  toAccountId: string;
  /** In the currency of both accounts (transfers are same-currency). */
  amount: number;
  currency: string;
  /** ISO time of the transfer. */
  date: string;
  note?: string;
  source: 'manual' | 'atm';
  /** Fingerprint of the detected message this came from. */
  captureRef?: string;
  deleted?: boolean;
  updatedAt: string;
  synced: 0 | 1;
}
