/** One income listed in the profile. */
export interface ListedIncome {
  label?: string;
  amount?: number;
}

/** Labels are compared without case or surrounding spaces. */
export const normalizeIncomeLabel = (label: string | undefined | null): string => (label ?? '').trim().toLowerCase();

/**
 * What the profile adds to a month's income on top of the real transactions.
 *
 * A listed income stands for money that is expected. Once a deposit named
 * after it has been recorded as an income transaction this month, that
 * transaction already counts in the totals, so the listed amount must not be
 * added a second time: the real amount replaces the expected one.
 */
export function expectedIncomeNotYetReceived(listed: ListedIncome[], receivedLabels: Set<string> | undefined): number {
  return listed.reduce((sum, item) => {
    const amount = Number(item?.amount) || 0;
    if (receivedLabels && receivedLabels.has(normalizeIncomeLabel(item?.label))) return sum;
    return sum + amount;
  }, 0);
}
