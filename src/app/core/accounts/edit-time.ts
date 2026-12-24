/**
 * Time of an edit. The newer copy wins, so an edit is always later than the copy it was made
 * on, even when the clock of this phone is behind the one that made that copy.
 */
export const editTimeAfter = (previous?: string): string => {
  const before = previous ? Date.parse(previous) : NaN;
  const now = Date.now();
  return new Date(before >= now ? before + 1 : now).toISOString();
};
