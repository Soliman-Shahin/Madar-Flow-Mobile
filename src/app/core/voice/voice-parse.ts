import { findSpokenAmount, isCurrencyToken, normalizeSpeech, splitPricePrefix } from './voice-numbers';
import { roundMoney } from 'src/app/core/accounts/account-balance';

export interface VoiceEntry {
  /** The amount, or null when none was heard. */
  amount: number | null;
  type: 'income' | 'outcome';
  /** What it was for, with the amount, the currency and the verb taken out. Empty when nothing was left. */
  description: string;
}

/** Words that say money came in ("قبضت", "جالي", "received"). Anything else is taken as spending. */
const INCOME = new Set([
  'استلمت', 'استلام', 'قبضت', 'قبض', 'جالي', 'جاني', 'جتلي', 'وصلني', 'وصلتلي', 'وصلت', 'حولولي', 'اتحولي', 'اتحول',
  'دخلي', 'دخلت', 'دخل', 'كسبت', 'ربحت', 'مرتب', 'مرتبي', 'راتب', 'راتبي', 'مكافاه', 'علاوه', 'عمولتي', 'استرجعت',
  'received', 'receive', 'earned', 'salary', 'income', 'paid', 'got',
]);
/** The verbs of spending: dropped from the description (they say what happened, not what it was for). */
const SPENDING_VERBS = new Set([
  'صرفت', 'دفعت', 'اشتريت', 'سددت', 'جبت', 'خدت', 'حطيت', 'طلبت', 'حاسبت', 'خلصت', 'ودفعت',
  'spent', 'paid', 'bought', 'purchased', 'ordered', 'i', 'my',
]);
/** Small words at the start of what is left ("على قهوة" -> "قهوة"). */
const FILLER = new Set(['على', 'علي', 'في', 'ب', 'ل', 'لل', 'من', 'عشان', 'علشان', 'ده', 'دي', 'كان', 'فى', 'for', 'on', 'at', 'to', 'the', 'a', 'an', 'of', 'in', 'from', 'with', 'و', 'and']);

const MAX_DESCRIPTION = 60;

/** One transcript, read for an amount, a type and what it was for. */
export function parseVoiceEntry(transcript: string): VoiceEntry {
  const spoken = normalizeSpeech(transcript);
  const raw = spoken.split(' ').filter(Boolean);
  const tokens = splitPricePrefix(raw);
  const amount = findSpokenAmount(tokens);

  const income = tokens.some((t) => INCOME.has(t));

  const kept: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (amount && i >= amount.from && i < amount.from + amount.length) continue;
    const t = tokens[i];
    if (isCurrencyToken(t) || SPENDING_VERBS.has(t) || INCOME.has(t)) continue;
    kept.push(t);
  }
  while (kept.length && FILLER.has(kept[0])) kept.shift();
  while (kept.length && FILLER.has(kept[kept.length - 1])) kept.pop();
  const description = kept.join(' ').slice(0, MAX_DESCRIPTION).trim();

  return { amount: amount ? roundMoney(amount.value) : null, type: income ? 'income' : 'outcome', description };
}

/**
 * The recogniser gives several guesses of the same sentence. The first that has an amount wins,
 * since that is what the form needs; otherwise the first guess.
 */
export function bestVoiceEntry(matches: string[]): VoiceEntry | null {
  const parsed = matches.filter((m) => typeof m === 'string' && m.trim()).map(parseVoiceEntry);
  if (!parsed.length) return null;
  return parsed.find((p) => p.amount !== null) ?? parsed[0];
}
