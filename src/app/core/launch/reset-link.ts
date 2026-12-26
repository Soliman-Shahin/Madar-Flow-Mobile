/**
 * The token of a password-reset link: the https link of the e-mail (Android App Links) or the
 * madarflow:// link behind the web page's button. Any other address gives null.
 */
export function passwordResetToken(url: string): string | null {
  try {
    const u = new URL(url);
    const ours =
      (u.protocol === 'https:' && u.host === 'flow-api.orbit-madar.com' && u.pathname === '/account/reset-password') ||
      (u.protocol === 'madarflow:' && u.hostname === 'auth' && u.pathname === '/reset-password');
    return ours ? u.searchParams.get('token') : null;
  } catch {
    return null;
  }
}
