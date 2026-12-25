import { moneyDecimals } from './currencies';

export function formatCurrency(
  value: number | null | undefined,
  currencyCode: string = '',
  locale: string = typeof navigator !== 'undefined'
    ? navigator.language
    : 'en-US'
): string {
  if (value == null || !isFinite(Number(value))) return '—';
  try {
    // No currency chosen yet: show the plain amount instead of guessing a code.
    if (!currencyCode) {
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(Number(value));
    }
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currencyCode,
      // Arabic: the code, as everywhere else in the app; its symbol pulls the sign to the wrong side
      currencyDisplay: locale.startsWith('ar') ? 'code' : 'symbol',
      maximumFractionDigits: moneyDecimals(currencyCode),
    })
      .format(Number(value))
      .replace(/\u200f/g, '');
  } catch {
    return String(value);
  }
}
