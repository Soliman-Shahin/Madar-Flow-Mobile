/**
 * The address a Shortcut opens to hand a bank message to the app:
 *   madarflow://capture?text=<the message, URL encoded>&sender=<who it is from, optional>
 *
 * Anything on the phone can open such an address (a web page, another app), so what it carries is
 * only ever put in Review for the person to look at: it is never recorded on its own.
 */
export const CAPTURE_URL_SCHEME = 'madarflow';
export const CAPTURE_URL_PREFIX = `${CAPTURE_URL_SCHEME}://capture?text=`;

/** A bank message is a few lines; this is far above any real one. */
const MAX_TEXT = 2000;
const MAX_SENDER = 40;

export interface CaptureUrl {
  text: string;
  sender?: string;
}

const clean = (v: string): string => v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The message (and sender) in a capture address, or null when the address is anything else or has no message. */
export function parseCaptureUrl(url: string | null | undefined): CaptureUrl | null {
  if (!url || typeof url !== 'string') return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== `${CAPTURE_URL_SCHEME}:` || u.hostname.toLowerCase() !== 'capture') return null;
  // the line breaks of a message matter little to the reader; keep them as spaces, but not unbounded
  const text = clean(u.searchParams.get('text') ?? '');
  if (!text || text.length > MAX_TEXT) return null;
  const sender = clean(u.searchParams.get('sender') ?? '').slice(0, MAX_SENDER);
  return sender ? { text, sender } : { text };
}
