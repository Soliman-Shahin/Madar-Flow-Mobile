/** A monthly spending limit: for everything the person spends, or for one category. */
export interface Budget {
  /** `localBudgetId`. */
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

/** `b_overall` or `b_cat_<categoryId>`: the id in the account says what the budget is for. */
export const budgetIdFor = (categoryId: string | null): string => (categoryId ? `b_cat_${categoryId}` : OVERALL_BUDGET_ID);

/** On the phone the person is part of the id: two people who share it both have a `b_overall`. */
export const localBudgetId = (owner: string, id: string): string => `${owner}:${id}`;
