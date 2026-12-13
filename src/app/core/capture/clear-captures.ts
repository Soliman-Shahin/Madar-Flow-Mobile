import { CaptureItem } from './capture.types';

/** A waiting payment that can be added without asking anything: its category is already known. */
export interface ClearCapture {
  item: CaptureItem;
  /** What the transaction is called (the listed income's name, or the merchant). */
  description: string;
  categoryId: string;
}

/**
 * Picks the waiting payments that are clear: a name, a category learned from
 * an earlier choice, and not a cash withdrawal (those are transfers and need
 * their accounts). `categoryFor` is the learned lookup, so this stays pure.
 */
export async function pickClearCaptures(
  items: CaptureItem[],
  nameOf: (item: CaptureItem) => string | undefined,
  categoryFor: (name: string) => Promise<string | null>
): Promise<ClearCapture[]> {
  const out: ClearCapture[] = [];
  for (const item of items) {
    if (item.kind === 'atm' || item.state !== 'pending') continue;
    const description = nameOf(item)?.trim();
    if (!description) continue;
    const categoryId = await categoryFor(description);
    if (categoryId) out.push({ item, description, categoryId });
  }
  return out;
}
