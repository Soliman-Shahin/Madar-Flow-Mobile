import { CAPTURE_URL_PREFIX, parseCaptureUrl } from './capture-url';

describe('parseCaptureUrl', () => {
  it('reads the message and the sender', () => {
    const r = parseCaptureUrl('madarflow://capture?sender=CIB&text=' + encodeURIComponent('Purchase of 214.29 EGP at Talabat'));
    expect(r).toEqual({ text: 'Purchase of 214.29 EGP at Talabat', sender: 'CIB' });
  });

  it('reads Arabic text and plus signs as spaces', () => {
    expect(parseCaptureUrl('madarflow://capture?text=' + encodeURIComponent('شراء بمبلغ 50 جم'))?.text).toBe('شراء بمبلغ 50 جم');
    expect(parseCaptureUrl('madarflow://capture?text=paid+50+EGP')?.text).toBe('paid 50 EGP');
  });

  it('works without a sender', () => {
    expect(parseCaptureUrl(CAPTURE_URL_PREFIX + 'paid%2050')).toEqual({ text: 'paid 50' });
  });

  it('ignores any other address', () => {
    expect(parseCaptureUrl('https://example.com/capture?text=paid%2050')).toBeNull();
    expect(parseCaptureUrl('madarflow://login?text=paid%2050')).toBeNull();
    expect(parseCaptureUrl('com.googleusercontent.apps.123:/oauth2redirect?code=1')).toBeNull();
    expect(parseCaptureUrl('not a url')).toBeNull();
    expect(parseCaptureUrl(undefined)).toBeNull();
  });

  it('needs a message, and refuses one that is far too long', () => {
    expect(parseCaptureUrl('madarflow://capture?sender=CIB')).toBeNull();
    expect(parseCaptureUrl('madarflow://capture?text=%20%20')).toBeNull();
    expect(parseCaptureUrl('madarflow://capture?text=' + 'a'.repeat(2001))).toBeNull();
  });

  it('keeps control characters and long senders out', () => {
    const r = parseCaptureUrl('madarflow://capture?sender=' + 'S'.repeat(80) + '&text=' + encodeURIComponent('a\u0000b\nc'));
    expect(r?.text).toBe('a b c');
    expect(r?.sender?.length).toBe(40);
  });
});
