/** How many times the person must have confirmed a merchant, with the same category, before it can be recorded without asking. */
export const TRUST_AFTER = 3;

/** A new amount may be this much above the largest one already confirmed. */
export const AMOUNT_HEADROOM = 1.5;

export interface MerchantHistory {
  category: string;
  /** Times in a row the person confirmed this merchant with this category. */
  confirms?: number;
  /** Largest amount they confirmed. */
  maxAmount?: number;
}

/** What the memory holds for a merchant after the person confirms another payment. */
export function afterConfirm(prev: MerchantHistory | undefined, category: string, amount?: number): Required<MerchantHistory> {
  const same = !!prev && prev.category === category;
  const amt = Number.isFinite(amount) && (amount as number) > 0 ? (amount as number) : 0;
  return {
    category,
    confirms: same ? (prev!.confirms ?? 1) + 1 : 1,
    maxAmount: Math.max(same ? prev!.maxAmount ?? 0 : 0, amt),
  };
}

/**
 * A merchant is trusted when the person confirmed it enough times with one category and
 * this payment is not much larger than anything they confirmed before. A first-time
 * merchant, a changed category or an unusual amount always goes to Review.
 */
export function isTrusted(history: MerchantHistory | undefined | null, amount: number): boolean {
  if (!history || !(amount > 0)) return false;
  if ((history.confirms ?? 0) < TRUST_AFTER) return false;
  const max = history.maxAmount ?? 0;
  return max > 0 && amount <= max * AMOUNT_HEADROOM;
}
