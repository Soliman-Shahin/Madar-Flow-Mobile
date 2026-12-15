/** What the home-screen widget can ask the app to open: the add form, as an expense, as an income, or from a receipt photo. */
export type QuickAddStart = 'expense' | 'income' | 'scan';

const KINDS: readonly QuickAddStart[] = ['expense', 'income', 'scan'];

/** Anything that is not one of the three is ignored (the intent can come from any app). */
export function parseLaunchKind(raw: unknown): QuickAddStart | null {
  return typeof raw === 'string' && (KINDS as readonly string[]).includes(raw) ? (raw as QuickAddStart) : null;
}
