import { moneyDecimals } from './currencies';

/**
 * Money formatting for the Calm Personal Ledger design.
 *
 * - Western digits (0-9) and `,` grouping / `.` decimals in every language,
 *   so amounts line up identically in Arabic and English.
 * - A true minus sign (U+2212) instead of a hyphen.
 * - Two fraction digits, or the three a dinar or an Omani rial has.
 *
 * Bidi isolation is the renderer's job: wrap the output in `<bdi dir="ltr">`
 * (see `AmountComponent`) so the sign never flips in RTL.
 */

export type MoneyKind = 'income' | 'expense' | 'neutral';

export const MINUS_SIGN = '−';

export interface MoneyParts {
  /** '+', '−' or '' */
  sign: string;
  /** Absolute value with grouping and decimals, e.g. "1,234.50" */
  digits: string;
}

const formatterFor = (min: number, max: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });
const TWO = formatterFor(2, 2);
const THREE = formatterFor(3, 3);
/** No currency given (a chart, a sample): the third digit shows only when there is one. */
const UNKNOWN = formatterFor(2, 3);

/**
 * Split an amount into sign and digits.
 *
 * `income` → '+', `expense` → '−' (the stored amount is a positive magnitude),
 * `neutral` → '−' only when the value is negative. Zero never gets a sign.
 */
export function formatMoneyParts(
  value: number | null | undefined,
  kind: MoneyKind = 'neutral',
  showSign = true,
  currency?: string | null
): MoneyParts | null {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;

  const magnitude = Math.abs(n);
  const digits = (!currency ? UNKNOWN : moneyDecimals(currency) === 3 ? THREE : TWO).format(magnitude);

  let sign = '';
  if (showSign && magnitude !== 0) {
    if (kind === 'income') sign = '+';
    else if (kind === 'expense') sign = MINUS_SIGN;
    else if (n < 0) sign = MINUS_SIGN;
  } else if (!showSign && kind === 'neutral' && n < 0 && magnitude !== 0) {
    // A negative neutral value is still negative even when signs are hidden.
    sign = MINUS_SIGN;
  }

  return { sign, digits };
}

/** Plain-text form, e.g. "−842.50 USD". Returns '—' for missing values. */
export function formatMoney(
  value: number | null | undefined,
  options: {
    currency?: string | null;
    kind?: MoneyKind;
    showSign?: boolean;
  } = {}
): string {
  const parts = formatMoneyParts(value, options.kind, options.showSign ?? true, options.currency);
  if (!parts) return '—';
  const currency = options.currency ? ` ${options.currency}` : '';
  return `${parts.sign}${parts.digits}${currency}`;
}
