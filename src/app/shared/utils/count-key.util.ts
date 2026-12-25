/** The plural key for `n`. Arabic: 3-10 take the plural (OTHER), 11-99 the singular (MANY). */
export function countKey(prefix: string, n: number, stem = 'COUNT'): string {
  const tail = n % 100;
  const form = n === 1 ? 'ONE' : n === 2 ? 'TWO' : tail >= 3 && tail <= 10 ? 'OTHER' : 'MANY';
  return `${prefix}.${stem}_${form}`;
}
