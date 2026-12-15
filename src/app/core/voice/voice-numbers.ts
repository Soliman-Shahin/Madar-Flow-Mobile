/**
 * Amounts as people say them, in Egyptian Arabic, standard Arabic and English:
 * "خمسين", "ميتين وخمسين", "ألف وخمسمية", "خمسين ونص", "5 آلاف", "two hundred fifty".
 * Pure functions; the words are matched on the spelling that `normalizeSpeech` produces.
 */

/** Digits (Arabic-Indic and Persian too), one spelling of alef/yeh/teh-marbuta, no diacritics, lower case. */
export function normalizeSpeech(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/٫/g, '.')
    .replace(/٬/g, '')
    .replace(/،/g, ',')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

type Word =
  | { kind: 'add'; value: number }
  | { kind: 'thousand'; times?: number }
  | { kind: 'million'; times?: number }
  | { kind: 'hundredOf' }
  | { kind: 'fraction'; value: number };

const add = (value: number): Word => ({ kind: 'add', value });

const WORDS: Record<string, Word> = {};
function define(words: string[], word: Word): void {
  for (const w of words) WORDS[w] = word;
}

// units
define(['صفر', 'zero'], add(0));
define(['واحد', 'واحده', 'one'], add(1));
define(['اتنين', 'اثنين', 'اثنان', 'اتنان', 'two'], add(2));
define(['تلاته', 'ثلاثه', 'تلات', 'ثلاث', 'three'], add(3));
define(['اربعه', 'اربع', 'four'], add(4));
define(['خمسه', 'خمس', 'five'], add(5));
define(['سته', 'ست', 'six'], add(6));
define(['سبعه', 'سبع', 'seven'], add(7));
define(['تمانيه', 'ثمانيه', 'تمن', 'ثمان', 'تماني', 'eight'], add(8));
define(['تسعه', 'تسع', 'nine'], add(9));
define(['عشره', 'عشر', 'ten'], add(10));
// teens
define(['احداشر', 'احدعشر', 'حداشر', 'eleven'], add(11));
define(['اتناشر', 'اثناعشر', 'اطناشر', 'twelve'], add(12));
define(['تلتاشر', 'تلاتاشر', 'ثلاثهعشر', 'thirteen'], add(13));
define(['اربعتاشر', 'fourteen'], add(14));
define(['خمستاشر', 'fifteen'], add(15));
define(['ستاشر', 'sixteen'], add(16));
define(['سبعتاشر', 'seventeen'], add(17));
define(['تمنتاشر', 'eighteen'], add(18));
define(['تسعتاشر', 'nineteen'], add(19));
// tens
define(['عشرين', 'twenty'], add(20));
define(['تلاتين', 'ثلاثين', 'thirty'], add(30));
define(['اربعين', 'forty'], add(40));
define(['خمسين', 'fifty'], add(50));
define(['ستين', 'sixty'], add(60));
define(['سبعين', 'seventy'], add(70));
define(['تمانين', 'ثمانين', 'eighty'], add(80));
define(['تسعين', 'ninety'], add(90));
// hundreds
define(['ميه', 'ميت', 'مايه', 'مئه', 'مائه', 'مئة', 'مية'], add(100));
define(['ميتين', 'مئتين', 'مايتين', 'مئتان', 'مائتين'], add(200));
define(['تلتميه', 'تلاتميه', 'تلتميت', 'ثلاثميه', 'ثلاثمايه', 'ثلاثمائه'], add(300));
define(['ربعميه', 'اربعميه', 'ربعميت', 'اربعمايه', 'اربعمائه'], add(400));
define(['خمسميه', 'خمسميت', 'خمسمايه', 'خمسمائه'], add(500));
define(['ستميه', 'ستميت', 'ستمايه', 'ستمائه'], add(600));
define(['سبعميه', 'سبعميت', 'سبعمايه', 'سبعمائه'], add(700));
define(['تمنميه', 'تمانميه', 'تمنميت', 'ثمانميه', 'ثمانمايه', 'ثمانمائه'], add(800));
define(['تسعميه', 'تسعميت', 'تسعمايه', 'تسعمائه'], add(900));
// big
define(['الف', 'thousand'], { kind: 'thousand' });
define(['الفين', 'الفان'], { kind: 'thousand', times: 2 });
define(['الاف', 'تلاف', 'آلاف'], { kind: 'thousand' });
define(['مليون', 'million'], { kind: 'million' });
define(['مليونين'], { kind: 'million', times: 2 });
define(['hundred'], { kind: 'hundredOf' });
// halves and quarters, as in "خمسين ونص"
define(['نص', 'نصف', 'half'], { kind: 'fraction', value: 0.5 });
define(['ربع', 'quarter'], { kind: 'fraction', value: 0.25 });

const DIGITS = /^\d+(?:[.,]\d+)*$/;

function digitsValue(token: string): number | null {
  if (!DIGITS.test(token)) return null;
  // 1,500 is fifteen hundred; 1,5 and 1.5 are one and a half
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(token)) return Number(token.replace(/,/g, ''));
  const n = Number(token.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** The word a token stands for, also when "و" (and) is glued to its front. */
function wordOf(token: string): Word | null {
  if (WORDS[token]) return WORDS[token];
  if (token.length > 2 && token.startsWith('و') && WORDS[token.slice(1)]) return WORDS[token.slice(1)];
  return null;
}

/** True for a token that belongs to an amount (a digit group or a number word). */
export function isNumberToken(token: string): boolean {
  return digitsValue(token) !== null || wordOf(token) !== null;
}

export interface SpokenAmount {
  value: number;
  /** Index of the first token of the amount and how many tokens it takes. */
  from: number;
  length: number;
}

/** Words that name the money, and so make the number before them an amount with confidence. */
const CURRENCY = new Set(["جنيه", "جنيها", "جنيهات", "ج", "جم", "egp", "le", "pound", "pounds", "dollar", "dollars", "usd", "دولار", "ريال", "يورو", "eur"]);
export const isCurrencyToken = (t: string): boolean => CURRENCY.has(t);

/** Number words that are also everyday words ("ميه" is water, "ست" a lady): only trusted with a clue. */
const AMBIGUOUS = new Set(["ميه", "ميت", "ست", "تمن", "واحد", "عشر", "عشره", "خمس", "ربع"]);

/** Thousands spoken as one word: "خمستلاف" is five thousand, "تلاتلاف" three thousand. */
const FUSED_THOUSANDS = /^(.+?)(?:ت?لاف|تالاف|الاف)$/;
function splitFusedThousand(token: string): string[] | null {
  const m = FUSED_THOUSANDS.exec(token);
  if (!m || WORDS[token]) return null;
  let head = m[1];
  // "تلاتلاف" is "تلات" and "تلاف": the last letter of the number is shared with the "ت" of "تلاف"
  if (!isNumberToken(head) && isNumberToken(head + 'ت')) head += 'ت';
  if (!isNumberToken(head) && head.endsWith('ت') && isNumberToken(head.slice(0, -1))) head = head.slice(0, -1);
  return isNumberToken(head) ? [head, 'الاف'] : null;
}

/** "بخمسين" is "ب" (for) and "خمسين"; the same for "ب50". Fused thousands are split too. */
export function splitPricePrefix(tokens: string[]): string[] {
  const out: string[] = [];
  for (const t of tokens) {
    const fused = splitFusedThousand(t);
    if (fused) out.push(...fused);
    else if (t.length > 1 && t.startsWith("ب") && !WORDS[t] && isNumberToken(t.slice(1))) out.push("ب", t.slice(1));
    else out.push(t);
  }
  return out;
}

interface Run {
  value: number;
  from: number;
  end: number;
  digits: boolean;
}

function readRun(tokens: string[], start: number): Run | null {
  const firstWord = wordOf(tokens[start]);
  if (!isNumberToken(tokens[start]) || firstWord?.kind === "fraction") return null;
  let end = start;
  let total = 0;
  let current = 0;
  let fraction = 0;
  let sawNumber = false;
  let digits = false;
  for (let i = start; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === "و" || tok === "and") {
      // "and" only continues the amount when a number word follows
      if (i + 1 < tokens.length && isNumberToken(tokens[i + 1])) continue;
      break;
    }
    const d = digitsValue(tok);
    if (d !== null) {
      // two digit groups in a row are two numbers, not one
      if (sawNumber && !wordOf(tokens[i - 1] ?? "")) break;
      current += d;
      digits = true;
      sawNumber = true;
      end = i;
      continue;
    }
    const w = wordOf(tok);
    if (!w) break;
    sawNumber = true;
    end = i;
    if (w.kind === "add") current += w.value;
    else if (w.kind === "hundredOf") current = (current || 1) * 100;
    else if (w.kind === "thousand") {
      total += (w.times ?? (current || 1)) * 1000;
      if (!w.times) current = 0;
    } else if (w.kind === "million") {
      total += (w.times ?? (current || 1)) * 1_000_000;
      current = 0;
    } else if (w.kind === "fraction") fraction += w.value;
  }
  const value = total + current + fraction;
  return sawNumber && value > 0 ? { value, from: start, end, digits } : null;
}

/**
 * The amount in a list of tokens (already normalised and split with splitPricePrefix), or null.
 * With several numbers it picks the one that looks like a price: written with digits, after a "ب"
 * (for), or followed by a currency word; a bare "ميه" (water) or "ست" (lady) does not count
 * unless nothing better is there.
 */
export function findSpokenAmount(tokens: string[]): SpokenAmount | null {
  let best: { run: Run; score: number } | null = null;
  for (let start = 0; start < tokens.length; start++) {
    const run = readRun(tokens, start);
    if (!run) continue;
    let score = 0;
    if (run.digits) score += 2;
    if (tokens[run.from - 1] === "ب") score += 2;
    if (isCurrencyToken(tokens[run.end + 1] ?? "")) score += 3;
    const single = run.end === run.from && AMBIGUOUS.has(tokens[run.from]);
    if (single && score === 0) score -= 2;
    if (!best || score > best.score || (score === best.score && score >= 0)) best = { run, score };
    start = run.end;
  }
  return best ? { value: best.run.value, from: best.run.from, length: best.run.end - best.run.from + 1 } : null;
}
