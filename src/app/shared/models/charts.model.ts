export interface NamedValue {
  name: string;
  value: number;
  /** Category color, so charts match the ledger rows. */
  color?: string;
  /** The day a value belongs to, where the series is by day. */
  date?: Date;
}
