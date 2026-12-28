import { APIRequestContext, Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { expect, test } from './fixtures';
import { apiGet, apiPost, login } from './support';

const EMAIL = 'qa-user-pro@madarflow.test';
const PASSWORD = 'backup words';
const API = (process.env.E2E_API_TARGET || 'http://localhost:3111') + '/v1';

async function createBackup(page: Page): Promise<string> {
  await page.goto('/settings/backup');
  await page.getByRole('button', { name: /New backup/ }).click();
  await page.locator('ion-alert input').first().fill(PASSWORD);
  await page.locator('ion-alert input').last().fill(PASSWORD);
  const download = page.waitForEvent('download');
  await page.locator('ion-alert').getByRole('button', { name: 'Create' }).click();
  return (await download).path();
}

async function restore(page: Page, file: string) {
  await page.goto('/settings/backup');
  await page.locator('app-backup-restore input[type=file]').setInputFiles(file);
  await page.locator('ion-alert input').fill(PASSWORD);
  await page.locator('ion-alert').getByRole('button', { name: 'Restore' }).click();
}

const names = async (request: APIRequestContext) =>
  (await apiGet<{ description: string }[]>(request, '/expenses')).map((e) => e.description).filter((d) => d.startsWith('Backup '));

test('backup: what was deleted later comes back to the account, once', async ({ page, request }) => {
  test.setTimeout(150_000);
  let authorization = '';
  page.on('request', (r) => (authorization = r.headers()['authorization'] ?? authorization));
  await login(page, EMAIL);

  const category = await apiPost<{ _id: string }>(request, '/categories/create', { title: 'Backup food', icon: 'restaurant', color: '#c2410c', type: 'outcome' });
  const ids: string[] = [];
  for (const description of ['Backup one', 'Backup two'])
    ids.push((await apiPost<{ _id: string }>(request, '/expenses', { description, amount: 100, category: category._id, date: new Date().toISOString() }))._id);
  const updatedAt = new Date().toISOString();
  const send = async (method: 'put' | 'delete', path: string, data?: unknown) => {
    const res = await request[method](API + path, { headers: { Authorization: authorization }, data });
    expect(res.ok(), await res.text()).toBeTruthy();
  };
  const asset = '/vault/assets/backup-asset-1';
  const budget = `/budgets/b_cat_${category._id}`;
  await send('put', asset, { type: 'other', name: 'Backup watch', status: 'held', purchasedAt: updatedAt, cost: { amount: 80, currency: 'EGP' }, details: { currentValue: 90 }, updatedAt });
  await send('put', budget, { scope: 'category', categoryId: category._id, amount: 700, currency: 'EGP', updatedAt });

  const file = await createBackup(page);
  const saved = readFileSync(file, 'utf8');
  expect(JSON.parse(saved).metadata.totalExpenses).toBeGreaterThanOrEqual(2);
  expect(saved).not.toContain('Backup one');

  // Another device deletes a transaction, its category, the item and the limit.
  await send('delete', `/expenses/${ids[0]}`);
  await send('delete', `/categories/delete/${category._id}`);
  await send('delete', asset);
  await send('delete', budget);
  expect(await names(request)).toEqual(['Backup two']);

  for (const _ of ['first', 'again']) {
    await restore(page, file);
    await expect.poll(async () => (await names(request)).sort(), { timeout: 40_000 }).toEqual(['Backup one', 'Backup two']);
    await expect.poll(async () => (await apiGet<any[]>(request, '/vault/assets')).find((a) => a.name === 'Backup watch').isDeleted, { timeout: 40_000 }).toBe(false);
    const categories = (await apiGet<{ data: { _id: string; title: string }[] }>(request, '/categories/list?skip=0&limit=100')).data.filter((c) => c.title === 'Backup food');
    expect(categories.length).toBe(1);
    await expect
      .poll(async () => (await apiGet<any[]>(request, '/budgets')).filter((b) => !b.isDeleted && b.categoryId === categories[0]._id).map((b) => b.amount), { timeout: 40_000 })
      .toEqual([700]);
    await page.waitForTimeout(3000);
  }
  expect((await names(request)).length).toBe(2);
  await send('delete', asset); // the vault test starts from an empty vault
});
