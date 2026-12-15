/** What the home-screen widget can ask the app to open: the add form, as an expense, as an income, or from a receipt photo. */
export type QuickAddStart = 'expense' | 'income' | 'scan';

const KINDS: readonly QuickAddStart[] = ['expense', 'income', 'scan'];

/** Anything that is not one of the three is ignored (the intent can come from any app). */
export function parseLaunchKind(raw: unknown): QuickAddStart | null {
  return typeof raw === 'string' && (KINDS as readonly string[]).includes(raw) ? (raw as QuickAddStart) : null;
}

/**
 * The address the iPhone widget's buttons open: madarflow://add?kind=expense|income|scan.
 * Any app or page can open it, so only the three known kinds count; it only opens the add form.
 */
export function parseAddUrl(url: string | null | undefined): QuickAddStart | null {
  if (!url || typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'madarflow:' || u.hostname.toLowerCase() !== 'add') return null;
    return parseLaunchKind(u.searchParams.get('kind'));
  } catch {
    return null;
  }
}
