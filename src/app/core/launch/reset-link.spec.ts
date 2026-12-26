import { passwordResetToken } from './reset-link';

describe('passwordResetToken', () => {
  it('reads the token of the e-mail link and of the app link', () => {
    expect(passwordResetToken('https://flow-api.orbit-madar.com/account/reset-password?token=abc')).toBe('abc');
    expect(passwordResetToken('madarflow://auth/reset-password?token=abc')).toBe('abc');
  });

  it('ignores every other address', () => {
    for (const url of [
      'https://evil.example/account/reset-password?token=abc',
      'http://flow-api.orbit-madar.com/account/reset-password?token=abc',
      'https://flow-api.orbit-madar.com/account/delete/confirm?token=abc',
      'madarflow://add?kind=expense',
      'not a url',
    ]) {
      expect(passwordResetToken(url)).withContext(url).toBeNull();
    }
  });
});
