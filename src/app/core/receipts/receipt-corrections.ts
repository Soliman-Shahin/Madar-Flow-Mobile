import { nameSimilarity } from './receipt-known-items';
import { merchantKey } from './receipt-category';

/**
 * What the person fixed when reviewing a scan is remembered for next time: a
 * shop name the reader got wrong ("KAC SENSG") and the name they typed instead
 * ("KFC"). A later scan that reads the same (or nearly the same) wrong name is
 * given the corrected one before the person sees it. Stored on the device,
 * per account, like the category memory.
 */

export type MerchantAliases = Record<string, string>;

const aliasKey = (ownerId: string) =>
  `madarflow.receipt-merchant-alias.v1.${ownerId}`;

export function readMerchantAliases(ownerId: string): MerchantAliases {
  try {
    const raw = localStorage.getItem(aliasKey(ownerId));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Remembers `read -> typed` when the person changed the shop name. */
export function rememberMerchantName(
  ownerId: string,
  read: string | undefined,
  typed: string | undefined
): void {
  const key = merchantKey(read);
  const final = (typed ?? '').trim();
  if (!ownerId || !key || final.length < 2) return;
  // typed the same name (or only changed spacing and case): nothing to learn
  if (merchantKey(final) === key) return;
  try {
    const aliases = readMerchantAliases(ownerId);
    delete aliases[key]; // re-insert so the newest are last
    aliases[key] = final.slice(0, 60);
    const entries = Object.entries(aliases).slice(-100);
    localStorage.setItem(aliasKey(ownerId), JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage unavailable: the correction just will not be remembered */
  }
}

/** The corrected name for a shop name read earlier, or the name unchanged. */
export function correctMerchantName(
  aliases: MerchantAliases,
  merchant: string | undefined
): string | undefined {
  const key = merchantKey(merchant);
  if (!merchant || !key) return merchant;
  if (aliases[key]) return aliases[key];
  let best: string | undefined;
  let score = 0.8; // a close misreading of the same wrong name
  for (const [k, v] of Object.entries(aliases)) {
    const s = nameSimilarity(k, key);
    if (s >= score) {
      score = s;
      best = v;
    }
  }
  return best ?? merchant;
}
