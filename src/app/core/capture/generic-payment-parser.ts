/** A payment found in free text from any bank, wallet or country. */
export interface GenericPayment {
  amount: number;
  currency: string;
  type: 'income' | 'outcome';
}

// Currency words and symbols mapped to ISO codes. Three-letter codes not listed
// here are accepted too when they are written in capitals next to a number.
const CURRENCY_WORDS: Record<string, string> = {
  'جم': 'EGP', 'ج.م': 'EGP', 'جنيه': 'EGP', 'جنية': 'EGP', 'EGP': 'EGP', 'LE': 'EGP', 'L.E': 'EGP', 'E£': 'EGP',
  'ر.س': 'SAR', 'ريال': 'SAR', 'SAR': 'SAR', 'SR': 'SAR',
  'د.إ': 'AED', 'درهم': 'AED', 'AED': 'AED',
  'د.ك': 'KWD', 'KWD': 'KWD', 'KD': 'KWD',
  'د.أ': 'JOD', 'JOD': 'JOD', 'JD': 'JOD',
  'USD': 'USD', 'US$': 'USD', '$': 'USD', 'دولار': 'USD',
  'EUR': 'EUR', '€': 'EUR', 'يورو': 'EUR',
  'GBP': 'GBP', '£': 'GBP',
  'INR': 'INR', '₹': 'INR', 'RS': 'INR',
  'TRY': 'TRY', '₺': 'TRY',
  'NGN': 'NGN', '₦': 'NGN',
  'MAD': 'MAD', 'درهم مغربي': 'MAD',
};

const DEBIT = [
  'debited', 'debit', 'spent', 'paid', 'payment of', 'purchase', 'withdrawn', 'withdrawal', 'sent', 'charged', 'transferred to', 'deducted', 'pos ',
  'خصم', 'خصمنا', 'تم دفع', 'دفعت', 'دفع', 'شراء', 'سحب', 'تم تحويل', 'حولت', 'ارسلت', 'أرسلت', 'مدين', 'تم خصم',
];
const CREDIT = [
  'credited', 'received', 'deposit', 'deposited', 'refund', 'refunded', 'added to your', 'transferred to your', 'salary',
  'استلمت', 'تم استلام', 'استلام', 'إيداع', 'ايداع', 'تم إيداع', 'تم ايداع', 'استرداد', 'دائن', 'وصلك', 'تم تحويل إلى حسابك', 'إلى حسابك',
];
const BALANCE_WORDS = /(?:balance|available|limit|رصيد|الرصيد|المتاح|الحد)\s*[:\-]?\s*$/i;
const NOT_PAYMENT = /\b(?:otp|one[- ]time|verification|code|password)\b|رمز|كود التحقق|كلمة المرور|عرض خاص|خصم\s*\d+\s*%|\d+\s*%\s*off/i;

const ARABIC_DIGITS = /[٠-٩]/g;
const normalise = (s: string) =>
  s
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')
    .replace(/\s+/g, ' ')
    .trim();

function toNumber(raw: string): number {
  // "1,234.50" or "1.234,50": the last separator is the decimal one
  const lastDot = raw.lastIndexOf('.');
  const lastComma = raw.lastIndexOf(',');
  let s = raw;
  if (lastComma > lastDot && raw.length - lastComma <= 3) s = raw.replace(/\./g, '').replace(',', '.');
  else s = raw.replace(/,/g, '');
  return Number(s);
}

function currencyOf(word: string): string | null {
  const w = word.trim().toUpperCase();
  const lower = word.trim();
  return CURRENCY_WORDS[w] ?? CURRENCY_WORDS[lower] ?? (/^[A-Z]{3}$/.test(w) && w === word.trim() ? w : null);
}

/**
 * Reads the first payment amount in a message: the number that sits next to a
 * currency and is not an account balance or limit. Direction comes from words
 * like "debited" or "received"; when the text says neither (or both), nothing is
 * returned, so the app never guesses whether money came in or went out.
 */
export function parseGenericPayment(text: string): GenericPayment | null {
  const t = normalise(text);
  if (!t || NOT_PAYMENT.test(t)) return null;

  const num = '(\\d{1,3}(?:[,.]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
  const known = Object.keys(CURRENCY_WORDS)
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.$]/g, (c) => '\\' + c))
    .join('|');
  // a known word or symbol, or any three capital letters standing alone
  const cur = `((?<![A-Za-z])(?:${known}|[A-Z]{3})(?![A-Za-z])|[€£₹₺₦]|(?<![A-Za-z])(?:جم|جنيه|جنية|ريال|درهم|دولار|يورو))`;
  const re = new RegExp(`(?:${cur}\\s*${num}(?![\\d.,]*\\d)|${num}\\s*${cur})`, 'g');

  let found: GenericPayment | null = null;
  for (const m of t.matchAll(re)) {
    const before = t.slice(Math.max(0, (m.index ?? 0) - 25), m.index ?? 0);
    if (BALANCE_WORDS.test(before)) continue;
    const currencyWord = m[1] ?? m[4];
    const amountText = m[2] ?? m[3];
    const code = currencyWord ? currencyOf(currencyWord) : null;
    const amount = amountText ? toNumber(amountText) : NaN;
    if (!code || !Number.isFinite(amount) || amount <= 0) continue;
    found = { amount, currency: code, type: 'outcome' };
    break;
  }
  if (!found) return null;

  const lower = t.toLowerCase();
  const hasDebit = DEBIT.some((w) => lower.includes(w));
  const hasCredit = CREDIT.some((w) => lower.includes(w));
  if (hasDebit === hasCredit) return null;
  found.type = hasCredit ? 'income' : 'outcome';
  return found;
}
