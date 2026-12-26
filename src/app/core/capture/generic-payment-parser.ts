import { VAULT_CURRENCIES } from '../vault/vault-meta';

/** A payment found in free text from any bank, wallet or country. */
export interface GenericPayment {
  amount: number;
  currency: string;
  type: 'income' | 'outcome';
  /** Paying off a credit card: money between the person's own accounts, neither income nor spending. */
  cardPayment?: true;
}

// Currency words and symbols mapped to ISO codes. Three-letter codes not listed
// here are accepted too when the app knows them (never "POS 1234" or "REF 1234").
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
const BALANCE_WORDS = /(?:bal(?:ance)?|available|limit|رصيد\S*|المتاح|الحد)(?:\s+(?:is|now|هو|الآن|الان|الحالي|المتاح))*\s*[:\-]?\s*$/i;
/** Money that arrived by transfer: the words for a transfer alone say it left. */
const TRANSFER_IN = /transferred to your|(?:تم تحويل|حولت?).*(?:إلى|الى) حسابك/;
const NOT_PAYMENT = /\b(?:otp|one[- ]time|verification|code|password)\b|رمز|كود التحقق|كلمة المرور|عرض خاص|خصم\s*\d+\s*%|\d+\s*%\s*off/i;
/** Nothing was paid: it was refused, taken back, or is only being asked for. */
const NOT_DONE = /\b(?:declined|rejected|failed|unsuccessful|insufficient|reversed|unpaid|overdue|is due)\b|رفض|مرفوض|فشل|(?<!(?:إذا|اذا|لو|إن|ان) )لم [تي]تم|غير كاف|يرجى (?:دفع|سداد)/i;

/** Money put on a credit card, or taken from an account for it. Buying something with the card is not this. */
const CARD_PAYMENT = new RegExp(
  [
    'credit card payment',
    'credit card\\b.{0,30}\\bpayment\\b.{0,40}\\breceived',
    '\\b(?:received|credited|deposited|payment|paid)\\b.{0,40}\\b(?:to|towards?|into)\\s+(?:your\\s+|the\\s+)?credit card',
    '\\bpayment\\b.{0,30}\\breceived\\b.{0,20}\\bon (?:your|the) credit card',
    '(?:سداد|سددت)(?:\\s+|.{0,40}(?:\\sل|مديونية\\s+|مستحقات\\s+))(?:ال)?بطاق\\S*\\s+(?:ال)?[اإ]ئتمان',
    '(?:إيداع|ايداع|استلام|إضافة|اضافة).{0,40}\\s(?:على\\s+|في\\s+|إلى\\s+|الى\\s+|ل)(?:ال)?بطاق\\S*\\s+(?:ال)?[اإ]ئتمان',
  ].join('|')
);
/** Money back from a shop, a purchase, or a statement that only asks for a payment. */
const NOT_CARD_PAYMENT = /refund|cash ?back|purchase|\b(?:due|minimum|statement)\b|استرداد|كاش ?باك|شراء|مشتريات|كشف حساب|الحد الأدنى|مستحق السداد/;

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
  return CURRENCY_WORDS[w] ?? CURRENCY_WORDS[lower] ?? (VAULT_CURRENCIES.includes(lower) ? lower : null);
}

/**
 * Reads the first payment amount in a message: the number that sits next to a
 * currency and is not an account balance or limit. Direction comes from words
 * like "debited" or "received"; when the text says neither (or both), nothing is
 * returned, so the app never guesses whether money came in or went out.
 */
export function parseGenericPayment(text: string): GenericPayment | null {
  const t = normalise(text);
  if (!t || NOT_PAYMENT.test(t) || NOT_DONE.test(t)) return null;

  const num = '(\\d{1,3}(?:[,.]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
  const known = Object.keys(CURRENCY_WORDS)
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.$]/g, (c) => '\\' + c))
    .join('|');
  // a known word or symbol, or any three capital letters standing alone
  const cur = `((?<![A-Za-z])(?:${known}|[A-Z]{3})(?![A-Za-z])|[€£₹₺₦]|(?<![A-Za-z])(?:جم|جنيه|جنية|ريال|درهم|دولار|يورو))`;
  const re = new RegExp(`(?:${cur}\\s*${num}(?![\\d.,]*\\d)|${num}\\s*${cur}(?!\\s*\\d[\\d,]*\\.\\d{2}(?!\\d)))`, 'g'); // "card 5216 EGP 307.24": the figure after the currency is the money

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
  if (CARD_PAYMENT.test(lower) && !NOT_CARD_PAYMENT.test(lower)) {
    return { ...found, type: /debited|deducted|from your|خصم|من حساب/.test(lower) ? 'outcome' : 'income', cardPayment: true };
  }
  const arrived = TRANSFER_IN.test(lower) && !/from your|من حسابك/.test(lower);
  const hasDebit = !arrived && DEBIT.some((w) => lower.includes(w));
  const hasCredit = arrived || CREDIT.some((w) => lower.includes(w));
  if (hasDebit === hasCredit) return null;
  found.type = hasCredit ? 'income' : 'outcome';
  return found;
}
