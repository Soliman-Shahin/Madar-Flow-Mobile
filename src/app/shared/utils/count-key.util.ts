/** The plural key for `n`. Arabic: 3-10 take the plural (OTHER), 11-99 the singular (MANY). */
export function countKey(prefix: string, n: number): string {
  if (n === 1) return `${prefix}.COUNT_ONE`;
  if (n === 2) return `${prefix}.COUNT_TWO`;
  const tail = n % 100;
  return `${prefix}.${tail >= 3 && tail <= 10 ? 'COUNT_OTHER' : 'COUNT_MANY'}`;
}
