export interface SalaryDetail {
  label: string;
  amount: number;
  /** The account (its id) this income lands in; absent when not linked. */
  accountId?: string;
}
