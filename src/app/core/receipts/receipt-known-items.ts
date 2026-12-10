import { ReceiptItem } from './receipt.types';
import { UNREADABLE_ITEM } from './receipt-parser';

/**
 * Corrects the items read on the device with items this person already has
 * from earlier receipts of the same shop that the online reader read well.
 * A shop sells the same goods at the same prices again and again, so a price
 * plus a rough name match is a strong sign of the same product.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ً-ْـ]/g, '')
    .replace(/[^a-z0-9؀-ۿ]/g, '');

function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diag + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** 0..1, how alike two item names are (ignores spacing and Arabic spelling variants). */
export function nameSimilarity(a: string, b: string): number {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  return 1 - distance(x, y) / Math.max(x.length, y.length);
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

export function refineItems(
  items: ReceiptItem[],
  known: ReceiptItem[]
): ReceiptItem[] {
  if (!known.length) return items;
  const used = new Set<number>();
  const best = (
    pick: (k: ReceiptItem) => boolean,
    item: ReceiptItem
  ): number => {
    let at = -1;
    let score = -1;
    known.forEach((k, i) => {
      if (used.has(i) || !pick(k)) return;
      const s = item.name === UNREADABLE_ITEM ? 0 : nameSimilarity(item.name, k.name);
      if (s > score) {
        score = s;
        at = i;
      }
    });
    return at;
  };

  return items.map((item) => {
    const unreadable = item.name === UNREADABLE_ITEM;
    // 1. same price: take that product's name
    const byPrice = best((k) => same(k.amount, item.amount), item);
    if (byPrice >= 0) {
      const sim = unreadable ? 1 : nameSimilarity(item.name, known[byPrice].name);
      // A price that only one known product and one scanned line have is a
      // strong match on its own, so a badly garbled name ("كسبر اق" for
      // "مافا كزبرة") is still corrected, unless the line clearly reads as
      // some other known product.
      const onlyOne =
        known.filter((k) => same(k.amount, item.amount)).length === 1 &&
        items.filter((i) => same(i.amount, item.amount)).length === 1 &&
        !known.some(
          (k, i) => i !== byPrice && nameSimilarity(item.name, k.name) >= 0.7
        );
      if (sim >= 0.3 || (onlyOne && sim >= 0.1)) {
        used.add(byPrice);
        return { name: known[byPrice].name, amount: item.amount };
      }
    }
    // 2. a close name with a different price: a quantity glued in front of
    //    the price (120.00 for 20.00) is undone, any other price is kept
    if (!unreadable) {
      const byName = best((k) => nameSimilarity(item.name, k.name) >= 0.7, item);
      if (byName >= 0) {
        used.add(byName);
        const k = known[byName];
        const glued = Number('1' + k.amount.toFixed(2));
        return {
          name: k.name,
          amount: same(item.amount, glued) ? k.amount : item.amount,
        };
      }
    }
    return item;
  });
}
