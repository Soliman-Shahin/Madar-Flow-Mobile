/**
 * A stable name for a merchant, so "Carrefour Maadi 123" and "CARREFOUR - MAADI"
 * are recognised as the same place. Returns null when the text is too short
 * or has no letters to go on.
 */
export function merchantKey(title: string | undefined | null): string | null {
  if (!title) return null;
  const key = title
    .toLowerCase()
    .replace(/[٠-٩0-9]/g, ' ')
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const letters = key.replace(/\s/g, '');
  if (letters.length < 3) return null;
  // the first two words carry the brand; the rest is usually a branch or a till
  return key.split(' ').slice(0, 2).join(' ');
}
