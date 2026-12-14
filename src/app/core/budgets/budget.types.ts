/** A monthly spending limit: for everything the person spends, or for one category. `id` is also the server's clientId. */
export interface Budget {
  /** `b_overall` or `b_cat_<categoryId>`: the id says what it is for. */
  id: string;
  ownerUserId: string;
  scope: 'overall' | 'category';
  categoryId?: string;
  amount: number;
  /** ISO 4217, upper case. */
  currency: string;
  deleted?: boolean;
  /** ISO time of the last edit; the newer copy wins when synced. */
  updatedAt: string;
  /** 1 once the budget has this version. */
  synced: 0 | 1;
}

export const OVERALL_BUDGET_ID = 'b_overall';

/** The limits as the screens use them. */
export interface BudgetLimits {
  overall: number | null;
  byCategory: Record<string, number>;
}

export const budgetIdFor = (categoryId: string | null): string => (categoryId ? `b_cat_${categoryId}` : OVERALL_BUDGET_ID);
