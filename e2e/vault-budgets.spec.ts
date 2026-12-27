import { Browser, Page } from '@playwright/test';
import { asReturningVisitor, expect, test } from './fixtures';
import { apiGet, login } from './support';

/** Two signed-in devices of one account. The free plan allows a single device, so this is a paid one. */
const EMAIL = 'qa-user-pro@madarflow.test';

async function twoDevices(a: Page, browser: Browser) {
  const b = await (await browser.newContext()).newPage();
  await asReturningVisitor(b);
  await login(a, EMAIL);
  await login(b, EMAIL);
  return b;
}

const item = (page: Page, name: string) => page.locator('app-vault-page .vp__row', { hasText: name });

async function saveItem(page: Page, fields: Record<string, string>) {
  const form = page.locator('app-asset-form');
  for (const [label, value] of Object.entries(fields)) await form.getByLabel(label).fill(value);
  await form.locator('.vf__submit').click();
  await expect(form).toHaveCount(0);
}

test('vault: an offline edit and a deletion reach the other device', async ({ page: a, browser, request }) => {
  test.setTimeout(120_000);
  const b = await twoDevices(a, browser);
  await a.goto('/vault');
  await a.getByRole('button', { name: 'Add your first item' }).click();
  await a.locator('app-asset-form').getByRole('radio', { name: 'Other' }).click();
  await saveItem(a, { Name: 'E2E Watch', 'Amount paid': '80', 'Worth now': '90' });

  await b.goto('/vault');
  await expect(item(b, 'E2E Watch')).toContainText('90', { timeout: 20_000 });

  // The first edit is still being sent when the second one is saved offline.
  await item(a, 'E2E Watch').click();
  await saveItem(a, { 'Worth now': '120000000' });
  // a long total gets smaller, it is never cut in two lines
  await expect(a.locator('.vp__total')).toContainText('120,000,');
  expect(await a.locator('.vp__total').evaluate((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize))).toBeLessThan(1.6);
  await a.context().setOffline(true);
  await item(a, 'E2E Watch').click();
  await saveItem(a, { 'Worth now': '150' });
  await expect(item(a, 'E2E Watch')).toContainText('150');
  await a.context().setOffline(false);
  await a.goto('/vault');
  await expect
    .poll(async () => (await apiGet<{ name: string; details: { currentValue: number } }[]>(request, '/vault/assets')).find((x) => x.name === 'E2E Watch')?.details.currentValue, { timeout: 30_000 })
    .toBe(150);

  await b.goto('/vault');
  await expect(item(b, 'E2E Watch')).toContainText('150', { timeout: 20_000 });
  await item(b, 'E2E Watch').click();
  await b.locator('app-asset-form .vf__danger').click();
  await b.locator('ion-alert').getByRole('button', { name: 'Delete' }).click();
  await expect(item(b, 'E2E Watch')).toHaveCount(0);
  await expect.poll(async () => (await apiGet<{ name: string; isDeleted: boolean }[]>(request, '/vault/assets')).find((x) => x.name === 'E2E Watch')?.isDeleted).toBe(true);
  await a.goto('/vault');
  await expect(item(a, 'E2E Watch')).toHaveCount(0, { timeout: 20_000 });
  await b.context().close();
});

const total = (page: Page) => page.locator('app-budgets-page ion-item').first();

async function setLimit(page: Page, amount: string) {
  await total(page).click();
  await page.locator('app-budget-limit-sheet input').fill(amount);
  await page.locator('app-budget-limit-sheet').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('app-budget-limit-sheet')).toHaveCount(0);
}

test('budgets: the last limit set wins on both devices, and removing it removes it everywhere', async ({ page: a, browser, request }) => {
  test.setTimeout(120_000);
  const b = await twoDevices(a, browser);
  await a.goto('/budgets');
  await setLimit(a, '1000');
  await b.goto('/budgets');
  await expect(total(b)).toContainText('of 1,000', { timeout: 20_000 });

  // Set offline on A, then later on B: B's is the newer one.
  await a.context().setOffline(true);
  await setLimit(a, '800');
  await expect(total(a)).toContainText('of 800');
  await setLimit(b, '900');
  await expect.poll(async () => (await apiGet<{ scope: string; amount: number }[]>(request, '/budgets')).find((x) => x.scope === 'overall')?.amount).toBe(900);
  await a.context().setOffline(false);
  await a.goto('/budgets');
  await expect(total(a)).toContainText('of 900', { timeout: 20_000 });

  await total(a).click();
  await a.getByRole('button', { name: 'Remove limit' }).click();
  await expect(total(a)).toContainText('No limit');
  await expect.poll(async () => (await apiGet<{ scope: string; isDeleted: boolean }[]>(request, '/budgets')).find((x) => x.scope === 'overall')?.isDeleted).toBe(true);
  await b.goto('/budgets');
  await expect(total(b)).toContainText('No limit', { timeout: 20_000 });
  await b.context().close();
});
