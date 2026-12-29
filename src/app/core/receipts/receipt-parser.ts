import {
  ReceiptConfidence,
  ReceiptExtraction,
  ReceiptItem,
} from './receipt.types';
import { moneyDecimals } from 'src/app/shared/utils/currencies';
import { roundMoney } from 'src/app/core/accounts/account-balance';

/**
 * Turns the text of a receipt (from any reader) into fields. Pure and
 * deterministic, so it is tested with real-looking receipt text.
 *
 * Built for mixed Arabic / English receipts: Arabic-Indic digits, Arabic
 * decimal marks, totals that sit on the line below their word, and the many
 * "total"-like lines (sub-total, tax, change) that must not win.
 */

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')
    .replace(/[‎‏‪-‮؜]/g, '');
}

/** Parses "1,234.50", "1.234,50", "12,50", "1 234" into a number, or null. */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/\s/g, '');
  if (!/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // the later separator is the decimal one
    const dec = Math.max(lastDot, lastComma);
    s = s.slice(0, dec).replace(/[.,]/g, '') + '.' + s.slice(dec + 1);
  } else if (lastDot >= 0 || lastComma >= 0) {
    const idx = Math.max(lastDot, lastComma);
    const sep = s[idx];
    const tail = s.slice(idx + 1);
    const head = s.slice(0, idx);
    const manyOfSame = s.split(sep).length > 2;
    if (
      manyOfSame ||
      (tail.length === 3 && head.length >= 1 && /^\d{1,3}$/.test(head))
    ) {
      s = s.replace(/[.,]/g, ''); // thousands separator
    } else {
      s = head.replace(/[.,]/g, '') + '.' + tail;
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const AMOUNT_RE =
  /(?<![\d.,])(\d{1,3}(?:[ ,.]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,3})?)(?!\d)/g;

const TOTAL_STRONG =
  /(grand\s*total|total\s*due|amount\s*due|net\s*(?:total|amount)|total\s*amount|balance\s*due|الإجمالي\s*النهائي|الاجمالي\s*النهائي|اجمالي\s*الفاتورة|إجمالي\s*الفاتورة|صافي\s*الفاتورة|المبلغ\s*المطلوب|المطلوب\s*دفعه|المطلوب\s*بعد|بعد\s*الخصم|اجمالى\s*الفاتورة)/i;
const TOTAL_WORD =
  /(total|amount|المجموع|الإجمالي|الاجمالي|اجمالي|إجمالي|اجمالى|المطلوب|الصافي|صافي)/i;
/** Lines whose numbers are identifiers, not prices. */
const NOT_MONEY_LINE =
  /(tel|phone|mobile|fax|هاتف|تليفون|تلفون|موبايل|محمول|رقم|tax\s*id|order|www\.|http|@|\d{3,}\s*[-/]\s*\d{2,})/i;
const NOT_TOTAL =
  /(sub\s*-?\s*total|المجموع\s*الفرعي|قبل\s*الضريبة|before\s*tax|tax|vat|ضريبة|القيمة\s*المضافة|discount|خصم|change|الباقي|الباقى|المتبقي|المتبقى|عمولة|commission|cash|نقد|مدفوع|paid|tender|received|المستلم|service\s*charge|رسوم\s*الخدمة|tip|items?\s*count|qty|عدد|الكمية)/i;

function confidenceOf(strong: boolean): ReceiptConfidence {
  return strong ? 'high' : 'medium';
}

/**
 * The figure that belongs to a keyword: the first amount after it (preferring
 * one with decimals, so a stray "2" or "3" never wins), else the last amount
 * on the line. A line like "before discount 3485.00 due after 3136.50 2" has
 * several numbers, and only one is the total.
 */
function figureAfterKeyword(line: string, keyword: RegExp): number | undefined {
  const at = line.search(keyword);
  const all: Array<{ n: number; index: number; decimals: boolean }> = [];
  for (const m of line.matchAll(AMOUNT_RE)) {
    const n = parseAmount(m[1]);
    if (n !== null && n > 0 && n < 10_000_000) {
      all.push({ n, index: m.index ?? 0, decimals: /[.,]\d{2}$/.test(m[1]) });
    }
  }
  if (!all.length) return undefined;
  const after = all.filter((a) => a.index >= Math.max(at, 0));
  const pool = after.length ? after : all;
  const withDecimals = pool.find((a) => a.decimals);
  return (withDecimals ?? pool[after.length ? 0 : pool.length - 1]).n;
}

function findTotal(lines: string[]): {
  total?: number;
  confidence: ReceiptConfidence;
} {
  let best: { n: number; strong: boolean; idx: number } | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const strong = TOTAL_STRONG.test(line);
    const word = TOTAL_WORD.test(line);
    if (!word && !strong) continue;
    if (NOT_TOTAL.test(line) && !strong) continue;
    let n = figureAfterKeyword(line, strong ? TOTAL_STRONG : TOTAL_WORD);
    if (n === undefined && lines[i + 1] && !NOT_TOTAL.test(lines[i + 1])) {
      n = figureAfterKeyword(lines[i + 1], /^/); // the amount sits on the next line
    }
    if (n === undefined) continue;
    if (
      !best ||
      (strong && !best.strong) ||
      (strong === best.strong && (n > best.n || (n === best.n && i > best.idx)))
    ) {
      best = { n, strong, idx: i };
    }
  }
  if (best) return { total: best.n, confidence: confidenceOf(best.strong) };

  // fallback: the largest plain amount in the lower half, never tax, change,
  // a phone number or an id. Money on a receipt has two decimals.
  let max = 0;
  const from = Math.floor(lines.length / 2);
  for (let i = from; i < lines.length; i++) {
    const line = lines[i];
    if (NOT_TOTAL.test(line) || NOT_MONEY_LINE.test(line)) continue;
    for (const m of line.matchAll(AMOUNT_RE)) {
      if (!/[.,]\d{2}$/.test(m[1])) continue;
      const n = parseAmount(m[1]);
      if (n !== null && n > max && n < 1_000_000) max = n;
    }
  }
  return max > 0 ? { total: max, confidence: 'low' } : { confidence: 'low' };
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function iso(y: number, m: number, d: number): string | undefined {
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined;
  return date.toISOString().slice(0, 10);
}

function plausible(isoDate: string | undefined, now: Date): string | undefined {
  if (!isoDate) return undefined;
  const t = Date.parse(isoDate + 'T00:00:00Z');
  const max = now.getTime() + 2 * 86400000;
  const min = now.getTime() - 3 * 365 * 86400000;
  return t >= min && t <= max ? isoDate : undefined;
}

function findDate(text: string, now: Date): string | undefined {
  // 2026-11-03, 2026/11/03
  for (const m of text.matchAll(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) {
    const r = plausible(iso(+m[1], +m[2], +m[3]), now);
    if (r) return r;
  }
  // 03/11/2026, 3-11-26, 03.11.2026 (day first; month first only when day > 12)
  for (const m of text.matchAll(
    /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/g
  )) {
    const a = +m[1];
    const b = +m[2];
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const r =
      b > 12 && a <= 12
        ? plausible(iso(y, a, b), now)
        : plausible(iso(y, b, a), now);
    if (r) return r;
  }
  // 3 Nov 2026
  for (const m of text.matchAll(
    /\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(20\d{2})\b/g
  )) {
    const mo = MONTHS[m[2].toLowerCase()];
    const r = mo ? plausible(iso(+m[3], mo, +m[1]), now) : undefined;
    if (r) return r;
  }
  // Nov 3, 2026
  for (const m of text.matchAll(
    /\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/g
  )) {
    const mo = MONTHS[m[1].toLowerCase()];
    const r = mo ? plausible(iso(+m[3], mo, +m[2]), now) : undefined;
    if (r) return r;
  }
  return undefined;
}

const CURRENCIES: Array<[RegExp, string]> = [
  // Arabic abbreviations need their dots, so ordinary words never match.
  [/(?<![A-Za-z])EGP(?![A-Za-z])|\bL\.E\.?(?!\w)|ج\.\s?م|جنيه/i, 'EGP'],
  [/\bSAR\b|(?<![A-Za-z])SR[.\s]?\d|ر\.\s?س\.?|ريال\s*سعودي/i, 'SAR'],
  [/\bAED\b|د\.\s?إ|درهم/i, 'AED'],
  [/\bKWD\b|\bK\.?D\b|د\.\s?ك|دينار\s*كويتي/i, 'KWD'],
  [/\bBHD\b|د\.\s?ب|دينار\s*بحريني/i, 'BHD'],
  [/\bOMR\b|ر\.\s?ع|ريال\s*عماني/i, 'OMR'],
  [/\bJOD\b|دينار\s*أردني/i, 'JOD'],
  [/\bTND\b|دينار\s*تونسي/i, 'TND'],
  [/\bQAR\b|ر\.\s?ق|ريال\s*قطري/i, 'QAR'],
  // Symbols only count beside an amount: a lone "$" is usually OCR noise.
  [/\bUSD\b|\$\s?\d+[.,]\d{2}|\d+[.,]\d{2}\s?\$/i, 'USD'],
  [/\bEUR\b|€\s?\d|\d\s?€/i, 'EUR'],
  [/\bGBP\b|£\s?\d|\d\s?£/i, 'GBP'],
];

function findCurrency(text: string): string | undefined {
  for (const [re, code] of CURRENCIES) if (re.test(text)) return code;
  return undefined;
}

const HEADER_SKIP =
  /(receipt|invoice|فاتورة|إيصال|ايصال|tax\s*(id|no|number)|رقم\s*(ضريبي|السجل|الفاتورة)|tel|phone|هاتف|تليفون|mobile|date|التاريخ|time|الوقت|cashier|الكاشير|order|www\.|http|@|welcome|مرحبا)/i;

/** Drops stray one-letter or one/two-digit tokens at the edges (OCR specks). */
function trimNoiseTokens(line: string): string {
  const tokens = line.split(' ');
  const noise = (t: string) =>
    t.length <= 1 || (t.length <= 2 && /^\d+$/.test(t));
  while (tokens.length > 1 && noise(tokens[0])) tokens.shift();
  while (tokens.length > 1 && noise(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(' ');
}

/** Place names OCR commonly glues together. */
const GLUED_NAMES: Array<[RegExp, string]> = [
  [/شبينالكوم/g, 'شبين الكوم'],
  [/كفرالشيخ/g, 'كفر الشيخ'],
  [/كفرالدوار/g, 'كفر الدوار'],
  [/ابوالمطامير/g, 'ابو المطامير'],
  [/بيتالجملة/g, 'بيت الجملة'],
  [/بيتالجمله/g, 'بيت الجملة'],
];

export function fixKnownNames(name: string): string {
  return GLUED_NAMES.reduce((n, [re, to]) => n.replace(re, to), name);
}

function findMerchant(lines: string[]): string | undefined {
  for (const [at, raw] of lines.slice(0, 8).entries()) {
    const line = raw
      .replace(/[|*_=~#]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const letters = (line.match(/[A-Za-z؀-ۿ]/g) || []).length;
    const digits = (line.match(/\d/g) || []).length;
    if (letters < 3 || digits > letters) continue;
    if (HEADER_SKIP.test(line)) continue;
    // a line carrying a price is an item, not the shop name
    if (/\d+[.,]\d{2}(?!\d)/.test(line)) continue;
    if (/(^|\s)رقم(\s|$)|خدمة\s*العملاء|site\s*no|customer\s*(service|care)|hotline|din(e)?[\s-]*in|take\s*(away|out)|check\b/i.test(line)) continue;
    // stars or a digit glued to letters ("2xK*") are logo or print noise
    if (/[*]|\d[A-Za-z]|[A-Za-z]\d/.test(raw)) continue;
    // a stylised Arabic logo read as a few short mixed-script specks ("at الا")
    if (
      /[؀-ۿ]/.test(line) &&
      /[A-Za-z]/.test(line) &&
      line.split(' ').every((t) => t.length <= 3)
    ) {
      continue;
    }
    // a Latin line with no vowel is not a name ("XNKX")
    if (!/[؀-ۿ]/.test(line) && !/[AEIOUaeiou]/.test(line)) continue;
    // a logo read as letters is followed by lone-letter specks ("KAC SENSG",
    // "E", "N"): a real name line is followed by real text
    const next = (lines[at + 1] ?? '').replace(/[^A-Za-z؀-ۿ0-9]/g, '');
    if (lines[at + 1] !== undefined && /^[A-Za-z]$/.test(next)) continue;
    const clean = trimNoiseTokens(
      // OCR often leaves a stray dot before an Arabic word: "بيت .الجملة"
      line.replace(/\s+[.,،](?=[؀-ۿ])/g, ' ')
    );
    if (clean.length < 3) continue;
    const fixed = fixKnownNames(clean);
    return fixed.length > 40 ? fixed.slice(0, 40).trim() : fixed;
  }
  return undefined;
}

/**
 * Arabic receipts print "price  qty  value" in columns, and OCR often glues the
 * last two together ("135.00 1.280172.80" is 135.00 x 1.280 = 172.80, and
 * "144.50 1144.50" is 1 x 144.50). Tries every split of the glued token and
 * keeps the one where price x qty matches the value.
 */
export function splitQtyValue(
  price: number,
  glued: string
): { qty: number; value: number } | null {
  let best: { qty: number; value: number; err: number } | null = null;
  for (let i = 1; i < glued.length - 3; i++) {
    const q = glued.slice(0, i);
    const v = glued.slice(i);
    if (!/^\d+(?:\.\d{1,3})?$/.test(q) || !/^\d+\.\d{2}$/.test(v)) continue;
    const qty = Number(q);
    const value = Number(v);
    if (!(qty > 0) || !(value > 0)) continue;
    const err = Math.abs(qty * price - value);
    if (err <= Math.max(0.03, value * 0.005) && (!best || err < best.err)) {
      best = { qty, value, err };
    }
  }
  return best ? { qty: best.qty, value: best.value } : null;
}

/** Shown for a line whose amounts add up but whose name could not be read. */
export const UNREADABLE_ITEM = 'صنف غير واضح';

/** Name is usable only when it has real letters, not OCR crumbs like "aa". */
function usableName(name: string): boolean {
  if (/[؀-ۿ]/.test(name)) {
    return (name.match(/[؀-ۿ]/g) || []).length >= 3;
  }
  return /[A-Za-z]{4,}/.test(name);
}

const NUM_TOKEN = /\d+(?:[.,]\d+)*/g;
const DISCOUNT_LINE = /(?:خ[صس]م|discount)\s*[-:]?\s*(\d+[.,]\d{2})/i;

function cleanItemName(raw: string): string {
  let name = raw.replace(/[|*_=~#]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/[؀-ۿ]/.test(name)) {
    // OCR sprinkles short Latin fragments between Arabic words
    name = name
      .split(' ')
      .filter((t) => !/^[A-Za-z0-9.,'"`-]{1,4}$/.test(t) || /^\d{3,}$/.test(t))
      .join(' ');
  }
  name = name.replace(/(\S+\s+\S+\s+\S+.*?)\s+[ء-ي]{1,2}$/, '$1');
  name = trimNoiseTokens(name)
    .replace(/\s+[.,،](?=[؀-ۿ])/g, ' ')
    .replace(/[.\-_:|)(]+$/g, '')
    .trim();
  return name;
}

/** An item line read as columns; null when it does not look like one. */
function readColumns(line: string): { name: string; amount: number } | null {
  const tokens = [...line.matchAll(NUM_TOKEN)];
  if (tokens.length < 2) return null;
  const first = tokens[0].index ?? 0;
  const rawName = cleanItemName(line.slice(0, first));
  // a missing or garbled name still gives an item when its amounts add up
  const name = usableName(rawName) ? fixKnownNames(rawName) : UNREADABLE_ITEM;
  const nums = tokens.map((t) => t[0].replace(/,/g, '.'));
  // "name  price  qty" (right-to-left tables): a lone small whole number after
  // a price is the quantity, not the value
  if (
    nums.length === 2 &&
    /^[1-9]\d?$/.test(nums[1]) &&
    /^\d+\.\d{2}$/.test(nums[0]) &&
    Number(nums[0]) > 0
  ) {
    return { name, amount: Math.round(Number(nums[0]) * Number(nums[1]) * 100) / 100 };
  }
  const last = nums[nums.length - 1];
  const prevRaw = nums[nums.length - 2];
  const prev = Number.isFinite(Number(prevRaw)) ? Number(prevRaw) : null;
  if (prev !== null) {
    // price and value printed alike: a single unit
    const lastEq = Number(last);
    if (lastEq > 0 && Math.abs(lastEq - prev) < 0.005) {
      return { name, amount: lastEq };
    }
    // the printed price, a price with a stray third decimal (144.500), or one
    // with the quantity glued in front of it (120.00 for 20.00)
    const prices = [prev];
    if (/^\d+\.\d{2}0$/.test(prevRaw)) prices.push(Number(prevRaw.slice(0, -1)));
    if (/^1\d+\.\d{2}$/.test(prevRaw)) prices.push(Number(prevRaw.slice(1)));
    for (const price of prices) {
      const split = splitQtyValue(price, last);
      if (split && split.value <= price * 1000) {
        return { name, amount: split.value };
      }
    }
  }
  if (nums.length >= 3) {
    // the columns may come in any order (bidi text): find x * y = z
    for (let end = nums.length; end >= 3; end--) {
      const v = nums.slice(end - 3, end).map(Number);
      if (!v.every((n) => Number.isFinite(n) && n > 0)) continue;
      for (const [x, y, z] of [
        [0, 1, 2],
        [1, 2, 0],
        [0, 2, 1],
      ]) {
        if (Math.abs(v[x] * v[y] - v[z]) <= Math.max(0.03, v[z] * 0.005)) {
          return { name, amount: v[z] };
        }
      }
    }
  }
  // "name  1  value": a quantity of one and the unit price not read
  const qtyTok = tokens[tokens.length - 2];
  const qtyAlone =
    !!qtyTok &&
    /\s/.test(line[(qtyTok.index ?? 0) - 1] ?? ' ') &&
    /\s/.test(line[(qtyTok.index ?? 0) + qtyTok[0].length] ?? ' ');
  if (qtyAlone && /^1$/.test(prevRaw) && /^\d+\.\d{2}$/.test(last) && Number(last) > 0) {
    return { name, amount: Number(last) };
  }
  // "name  weight  value" with the unit price unread: a weight is printed with
  // three decimals (0.966), so the last amount is the line's value
  if (/^\d{1,3}\.\d{3}$/.test(prevRaw) && Number(last) > 0) {
    return { name, amount: Number(last) };
  }
  // the value repeats an earlier price while the quantity was misread
  // ("17.00 5 17.00"): a single unit
  const lastPrice = nums.slice(0, -1).findIndex((n) => n === last);
  if (lastPrice >= 0 && /^\d+\.\d{2}$/.test(last) && Number(last) > 0) {
    return { name, amount: Number(last) };
  }
  return null;
}

/** Payment, total and tax words: a line with one of them is never an item. */
const NOT_ITEM_WORD =
  /(الدفع|دفع|visa|cash|master|كاش|نقد|فيزا|كارت|الباقي|الباقى|المتبقي|المجموع|الاجمالي|الإجمالي|اجمالي|ضريبة|خصم|الخصم|رسوم|توصيل|الصافي)/i;

/**
 * Right-to-left tables print "price  name  qty": "EGP 245.00  وجبه شاورما 1".
 * The amount comes first, an Arabic name follows, and an optional small
 * quantity ends the line.
 */
function readPriceFirst(line: string): ReceiptItem | null {
  if (NOT_ITEM_WORD.test(line)) return null;
  const m = line.match(
    /^[|\s]*(?:[A-Za-z]{2,3}\.?\s*|ج\.?\s?م\.?\s*)?(\d+[.,]\d{2})\s*(?:[A-Za-z]{2,3}\.?\s*)?([؀-ۿ][؀-ۿ\s()\-]*[؀-ۿ)])\s*(?:\d{1,3}|[٠-٩]{1,3}|[A-Za-z|])?\s*$/
  );
  if (!m) return readPriceFirstLatin(line);
  const name = cleanItemName(m[2]);
  const amount = parseAmount(m[1]);
  if (!usableName(name) || amount === null || amount <= 0) return null;
  return { name: fixKnownNames(name).slice(0, 60), amount };
}

/** The same layout with a Latin name: "43.00      Mighty Combo M". */
function readPriceFirstLatin(line: string): ReceiptItem | null {
  if (/(vat|tax|sub\s*total|total|change|order|host|site|survey|invoice|scan|type|gross|sal[ec]s|bank|paid|amount|rest|balance|due|card|net|cash|d[il1]\w*count)/i.test(line)) {
    return null;
  }
  const m = line.match(
    /^[|\s]*(?:[A-Za-z]{2,3}\.?\s*)?(\d+[.,]\d{2})\s+([A-Za-z][A-Za-z0-9\s&'\-]*[A-Za-z0-9])\s*$/
  );
  if (!m) return null;
  const name = cleanItemName(m[2]);
  const amount = parseAmount(m[1]);
  if (!usableName(name) || amount === null || amount <= 0) return null;
  return { name: name.slice(0, 60), amount };
}

/**
 * "609.00 600.00 1 name": the price was misread by a digit. With a quantity of
 * 1 and two nearly equal amounts, the one printed again elsewhere on the
 * receipt (the gross figure) is the value, otherwise the larger.
 */
function readNearEqual(
  line: string,
  lines: string[]
): { name: string; amount: number } | null {
  const nums = [...line.matchAll(/\d+[.,]\d{2}(?!\d)/g)].map((m) => m[0]);
  const qty = line.match(/(?<![\d.,])([1-9]\d?)(?![\d.,])/);
  if (nums.length !== 2 || !qty) return null;
  const [a, b] = nums.map((n) => Number(n.replace(',', '.')));
  if (!(a > 0 && b > 0) || Math.abs(a - b) / Math.max(a, b) > 0.03) return null;
  const elsewhere = (n: string) =>
    lines.some((l) => l !== line && l.includes(n));
  const amount = elsewhere(nums[1]) && !elsewhere(nums[0])
    ? b
    : elsewhere(nums[0]) && !elsewhere(nums[1])
      ? a
      : Math.max(a, b);
  return { name: UNREADABLE_ITEM, amount };
}

/** The rest of a wrapped item name: letters only (a part number is dropped). */
function wrapContinuation(line: string): string | null {
  if (/\d+[.,]\d{2}/.test(line)) return null;
  if (NOT_TOTAL.test(line) || TOTAL_WORD.test(line) || HEADER_SKIP.test(line)) {
    return null;
  }
  const text = cleanItemName(
    line
      .replace(/\b\d{5,}\b/g, ' ')
      .replace(/(?<![A-Za-z])part\s*number(?![A-Za-z])/gi, ' ')
  );
  return /[A-Za-z؀-ۿ]{3}/.test(text) ? text : null;
}

/** Payment, gross and discount lines (OCR garbles the words: "dlscounts"). */
const PAYMENT_LINE =
  /^[\s|]*(?:الدفع|دفع|visa|cash|كاش|نقد|فيزا|master|bank|paid|gross|rest|balance|change|الباقي|الباقى|المتبقي)|الدفع|كار[تن]\s*\S{0,4}مان|ائتمان|credit\s*card|d[il1]\w{0,2}count|gross\s*sal|net\s*sal|min\.?\s*charge|service(?:\s*charge)?\s*\d|items?\s*count/i;

function findItems(lines: string[]): ReceiptItem[] {
  const items: ReceiptItem[] = [];
  // an item whose name sat after its numbers can run on to the next lines
  let wrap: { at: number; left: number } | null = null;
  for (const line of lines) {
    if (wrap) {
      const more = wrapContinuation(line);
      if (more) {
        const it = items[wrap.at];
        it.name = (it.name + ' ' + more).slice(0, 60);
        if (--wrap.left <= 0) wrap = null;
        continue;
      }
      wrap = null;
    }
    // a discount line is skipped: items keep their printed value, like the
    // online reader, and the card line gives the total
    if (DISCOUNT_LINE.test(line)) continue;
    if (PAYMENT_LINE.test(line)) continue;
    if (
      NOT_TOTAL.test(line) ||
      TOTAL_WORD.test(line) ||
      HEADER_SKIP.test(line) ||
      NOT_MONEY_LINE.test(line)
    ) {
      continue;
    }
    const rtl = readPriceFirst(line);
    if (rtl) {
      items.push(rtl);
      if (items.length >= 40) break;
      continue;
    }
    const cols = readColumns(line) ?? readNearEqual(line, lines);
    if (cols) {
      let name = cols.name;
      // a column header glued before the name ("Description IRON SAM"): drop
      // it, and let the name run on to the next lines
      const head = name.match(/^(?:description|item|الوصف|البيان|الصنف|المنتج)\s+(?=\S)/i);
      if (head) {
        name = name.slice(head[0].length);
        wrap = { at: items.length, left: 2 };
      }
      // an item row with the name after its numbers (a header word before it:
      // "600.00 600.00 1 Description IRON SAM")
      if (name === UNREADABLE_ITEM) {
        const tail = line
          .replace(/^.*\d[.,]?\d*\s+/, '')
          .replace(/(?<![A-Za-z])(?:description|quantity|qty|price|total|item|part\s*number)(?![A-Za-z])|الوصف|البيان|الصنف|المنتج/gi, ' ');
        const alt = cleanItemName(tail);
        if (usableName(alt) && /[A-Za-z؀-ۿ]{3}/.test(alt)) {
          name = alt;
          wrap = { at: items.length, left: 2 };
        }
      }
      items.push({ name: name.slice(0, 60), amount: cols.amount });
      if (items.length >= 40) break;
      continue;
    }
    // "name  qty  price  value": the last amount is the line's value
    const m = line.match(
      /^[|\s]*(.*?[A-Za-z؀-ۿ][^\d]*?)[\s)(\]|]+(?:\d{1,3}\s+|\d+\s*[xX×]\s*)?(?:\d+[.,]\d{1,2}\s+)*(\d+[.,]\d{1,2})\s*$/
    );
    if (!m) continue;
    const name = cleanItemName(m[1]);
    const amount = parseAmount(m[2]);
    if (name.length >= 2 && amount !== null && amount > 0) {
      items.push({ name: name.slice(0, 60), amount });
    }
    if (items.length >= 40) break;
  }
  return items;
}

/**
 * Fixes what OCR commonly does to prices: letters read in place of digits
 * (O/o->0, l/I/|->1, S->5, B->8) inside a number-shaped token, and a space
 * around the decimal mark ("114 .57", "114. 57", "114 57" after a currency).
 */
export function fixOcrNumbers(text: string): string {
  const swap: Record<string, string> = {
    O: '0', o: '0', l: '1', I: '1', '|': '1', S: '5', B: '8',
  };
  return text
    .replace(/(?<![\w])(?=[\dOolI|SB]*\d)[\dOolI|SB]{1,6}[.,][\dOolI|SB]{2}(?![\w])/g, (t) =>
      t.replace(/[OolI|SB]/g, (c) => swap[c])
    )
    .replace(/(\d)\s+([.,])\s?(\d{2})(?!\d)/g, '$1$2$3')
    .replace(/(\d)([.,])\s+(\d{2})(?!\d)/g, '$1$2$3');
}

/**
 * Some receipts print the gross figure under a "total" word and the discount
 * and the real payment further down (gross 600, discounts 115, cash 485). When a
 * payment line equals total minus the discounts, that payment is the total.
 */
function totalAfterDiscounts(
  lines: string[],
  total: number | undefined
): number | undefined {
  if (total === undefined) return total;
  const amounts = (re: RegExp) =>
    lines
      .filter((l) => re.test(l))
      .flatMap((l) => [...l.matchAll(/\d+[.,]\d{2}(?!\d)/g)].map((m) => parseAmount(m[0])))
      .filter((n): n is number => n !== null && n > 0);
  const discounts = amounts(/d[il1][a-z]?s?c[o0]unt|خصم/i);
  const payments = amounts(/cash|bank|paid|نقد|مدفوع|visa|فيزا/i);
  if (!discounts.length || !payments.length) return total;
  const d = Math.max(...discounts);
  const printed = amounts(/./);
  const hit = payments.find(
    (p) =>
      Math.abs(p - (total - d)) < 0.01 ||
      printed.some((a) => Math.abs(a - (p + d)) < 0.01)
  );
  return hit ?? total;
}

/**
 * A total read from the "before discount" line while the items already add up
 * to the payable figure: the items' sum wins when it is printed on the receipt
 * (1771.40 under "required after discount"), or when total minus a printed
 * discount equals it.
 */
function totalFromItems(
  lines: string[],
  items: ReceiptItem[],
  total: number | undefined
): number | undefined {
  if (total === undefined || items.length < 2) return total;
  const sum = Math.round(items.reduce((a, i) => a + i.amount, 0) * 100) / 100;
  if (!(sum > 0) || sum >= total || Math.abs(sum - total) < 0.01) return total;
  const amountsOf = (l: string) =>
    [...l.matchAll(/\d+[.,]\d{2}(?!\d)/g)]
      .map((m) => parseAmount(m[0]))
      .filter((n): n is number => n !== null);
  const printed = lines.some((l) => amountsOf(l).some((n) => Math.abs(n - sum) < 0.005));
  const discounts = lines
    .filter((l) => /d[il1][a-z]?s?c[o0]unt|خصم/i.test(l))
    .flatMap(amountsOf);
  const explained = discounts.some((d) => Math.abs(total - d - sum) < 0.015);
  // a printed sum can also be a pre-tax subtotal: it only counts when no tax or
  // service line could explain the difference
  const taxed = lines.some((l) => /vat|tax|service|ضريبة|خدمة/i.test(l));
  return explained || (printed && discounts.length > 0 && !taxed) ? sum : total;
}

const THREE_DECIMAL_PRICE = /\d\.\d{3}(?![\d.,])/;

/** Words a receipt prints and an ordinary photo or screenshot does not. */
const RECEIPT_WORDS =
  /total|amount|invoice|receipt|cashier|\bcash\b|\bvat\b|\btax\b|change|\bqty\b|اجمالي|إجمالي|اجمالى|الإجمالي|الاجمالي|المجموع|المطلوب|صافي|الصافي|فاتورة|فاتوره|إيصال|ايصال|كاشير|ضريبة|الباقي|الباقى|نقد|مدفوع/i;
/** A currency counts only beside a figure: a lone "$" or "le" is how icons and noise get read. */
const CURRENCY = String.raw`(?:[$€£]|\b(?:EGP|SAR|AED|USD|EUR|KWD|L\.?E)\b|جنيه|ريال|درهم|دينار|ج\.\s?م|ر\.\s?س)`;
const PRICED = new RegExp(String.raw`${CURRENCY}[ :]?\d|\d ?${CURRENCY}`, 'i');

export function looksLikeReceipt(rawText: string): boolean {
  const text = normalizeDigits(rawText || '');
  return RECEIPT_WORDS.test(text) || PRICED.test(text);
}

export function parseReceipt(
  rawText: string,
  options: { now?: Date; source?: 'offline' | 'online' } = {}
): ReceiptExtraction {
  const now = options.now ?? new Date();
  const digits = normalizeDigits(rawText || '');
  const code = findCurrency(digits);
  // Dinars and the Omani rial print three decimals and the rules below read two (1.250 would pass for
  // 1250): move the point one digit, read, then divide back.
  if (moneyDecimals(code) === 3 && THREE_DECIMAL_PRICE.test(digits)) {
    const moved = digits.replace(/(\d),(?=\d{3}\.\d{3}(?!\d))/g, '$1').replace(/(\d)\.(\d)(\d{2})(?![\d.,])/g, '$1$2.$3');
    const r = parseReceipt(moved, options);
    // a total that is not printed that way (a whole number, a sum) is not certain
    const total = r.total !== undefined && !moved.includes(r.total.toFixed(2)) ? 'low' : r.confidence.total;
    return {
      ...r,
      total: r.total === undefined ? undefined : roundMoney(r.total / 10),
      items: r.items.map((i) => ({ ...i, amount: roundMoney(i.amount / 10) })),
      confidence: { ...r.confidence, total: /[٠-٩۰-۹]/.test(rawText) && r.source === 'offline' ? 'low' : total },
      rawText,
    };
  }
  const text = fixOcrNumbers(digits);
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  let items = findItems(lines);
  const found = findTotal(lines);
  // The payment line ("card ... 1414.45", read with a garbled name) is not an
  // item: drop a last line equal to the total when the others already reach it
  // (they can exceed it: discounts are not deducted from items).
  if (items.length >= 3 && found.total !== undefined) {
    const last = items[items.length - 1];
    const rest = items.slice(0, -1).reduce((a, i) => a + i.amount, 0);
    if (
      Math.abs(last.amount - found.total) < 0.005 &&
      rest >= found.total - Math.max(2, found.total * 0.02)
    ) {
      items = items.slice(0, -1);
    }
  }
  let total = found.total;
  total = totalAfterDiscounts(lines, total);
  total = totalFromItems(lines, items, total);
  let confidence = found.confidence;
  // Cross-check with the lines themselves: the items add up to roughly the
  // total. A total that is absurd against them (a phone number, "change due",
  // a stray digit) is replaced by the items' sum, and marked unsure.
  if (items.length >= 2) {
    const sum = Math.round(items.reduce((a, i) => a + i.amount, 0) * 100) / 100;
    if (sum > 0 && (total === undefined || total > sum * 10 || total < sum * 0.1)) {
      total = sum;
      confidence = 'low';
    }
  }
  // Reading Arabic-Indic digits from a photo is unreliable (a dropped decimal
  // mark turns 114.57 into 114,017), so a device reading of them is never
  // trusted: the person is asked to check the amount.
  const indicFromPhoto =
    (options.source ?? 'offline') === 'offline' && /[٠-٩۰-۹]/.test(rawText || '');
  if (indicFromPhoto) confidence = 'low';
  const date = findDate(text, now);
  const merchant = findMerchant(lines);
  return {
    merchant,
    date,
    total,
    currency: findCurrency(text),
    items,
    confidence: {
      total: total === undefined ? 'low' : confidence,
      date: date ? 'high' : 'low',
      merchant: merchant ? 'medium' : 'low',
    },
    source: options.source ?? 'offline',
    rawText,
  };
}
