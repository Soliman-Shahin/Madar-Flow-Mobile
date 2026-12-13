/** One income the person listed in their profile (their salary, a side job...). */
export interface IncomeSource {
  label: string;
  amount: number;
}

/** How far a deposit may differ from the listed amount and still be that income (deductions, bonuses). */
const TOLERANCE = 0.02;

/**
 * Which listed income a deposit is, if any. The amount has to be within 2% of
 * the listed one; with two close candidates the nearer wins. Only incoming
 * money in the profile's currency can match.
 */
export function matchIncome(
  deposit: { type: 'income' | 'outcome'; amount: number; currency: string },
  sources: IncomeSource[],
  currency: string
): IncomeSource | null {
  if (deposit.type !== 'income' || deposit.currency !== currency || !(deposit.amount > 0)) return null;
  let best: IncomeSource | null = null;
  let bestGap = Infinity;
  for (const s of sources) {
    if (!(s.amount > 0)) continue;
    const gap = Math.abs(deposit.amount - s.amount) / s.amount;
    if (gap <= TOLERANCE && gap < bestGap) {
      best = s;
      bestGap = gap;
    }
  }
  return best;
}
