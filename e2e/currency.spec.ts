import { expect, test } from './fixtures';
import { apiGet, login, NO_CURRENCY_EMAIL } from './support';

test('an account without a currency is asked to choose one after signing in, and it is stored', async ({ page, request }) => {
  await login(page, NO_CURRENCY_EMAIL);
  const prompt = page.getByRole('dialog', { name: 'Choose your currency' });
  await expect(prompt).toBeVisible({ timeout: 20_000 });
  await prompt.getByRole('radio', { name: 'EGP' }).click();
  await prompt.getByRole('button', { name: 'Save' }).click();
  await expect(prompt).toBeHidden();

  await expect.poll(() => apiGet<{ currency?: string }>(request, '/user/me').then((me) => me.currency), { timeout: 20_000 }).toBe('EGP');
});
