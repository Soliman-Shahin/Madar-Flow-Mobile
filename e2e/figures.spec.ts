import { expect, test } from './fixtures';
import { apiDelete, apiPost, login } from './support';

test('figures count every transaction, not only the newest 50', async ({ page, request }) => {
  const title = `Figures ${Date.now()}`;
  await login(page, 'qa-user-pro@madarflow.test');
  const category = await apiPost<{ _id: string }>(request, '/categories/create', { title, icon: 'restaurant', color: '#c2410c', type: 'outcome' });
  const date = new Date().toISOString();
  const ids: string[] = [];
  for (let i = 0; i < 60; i++)
    ids.push((await apiPost<{ _id: string }>(request, '/expenses', { description: `Figure ${i}`, amount: 1000, category: category._id, date }))._id);

  await page.goto('/home');
  await page.locator('ion-segment-button[value="charts"]').click();
  await expect(page.locator('ion-content').getByText(new RegExp(`${title} is the highest spending category at .*60,000\\.00`)).first()).toBeAttached({ timeout: 20_000 });

  await page.goto('/categories');
  const card = page.locator('app-categories').getByText(title).locator('xpath=ancestor::*[contains(., "transactions")][1]');
  await expect(card).toContainText('60 transactions', { timeout: 20_000 });

  // the other tests on this account look for theirs among the newest
  for (const id of ids) await apiDelete(request, `/expenses/${id}`);
});
