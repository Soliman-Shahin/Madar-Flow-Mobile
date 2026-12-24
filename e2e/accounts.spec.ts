import { Page } from '@playwright/test';
import { asReturningVisitor, expect, test } from './fixtures';
import { apiGet, apiPost, login } from './support';

/** A paid account: it may use a second device. */
const EMAIL = 'qa-user-pro@madarflow.test';

const account = (page: Page, name: string) =>
  page.locator('app-money-page ion-item', { hasText: name });

const total = (page: Page, amount: string) =>
  expect(page.locator('app-money-page .mf-hero__amount')).toContainText(amount);

async function openMoney(page: Page) {
  await page.goto('/money');
  await expect(page.getByRole('heading', { name: 'My accounts' })).toBeVisible({ timeout: 20_000 });
}

async function addAccount(page: Page, kind: string, name: string, balance: string) {
  await page.getByRole('button', { name: 'Add account' }).first().click();
  await page.getByRole('radio', { name: kind }).click();
  await page.locator('#af-balance input').fill(balance);
  await page.locator('app-account-form input[name="name"]').fill(name);
  await page.locator('app-account-form').getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.locator('app-account-form')).toHaveCount(0);
}

test('accounts and transfers: every balance is right after every step, on both devices', async ({ page, browser, request }) => {
  test.setTimeout(150_000);
  await login(page, EMAIL);
  await openMoney(page);

  await addAccount(page, 'Bank', 'E2E Bank', '1,000');
  await expect(account(page, 'E2E Bank')).toContainText('1,000.00');
  await addAccount(page, 'Cash', 'E2E Box', '50');
  await total(page, '1,050.00');

  await account(page, 'E2E Bank').click();
  await page.locator('#af-balance input').fill('1200');
  await page.locator('app-account-form').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(account(page, 'E2E Bank')).toContainText('1,200.00');
  await total(page, '1,250.00');

  await page.goto('/accounts/transfers');
  await page.getByRole('button', { name: 'New transfer' }).click();
  await page.locator('app-transfer-form input[type="number"]').fill('300.5');
  await page.locator('app-transfer-form').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('app-transfers-page ion-item', { hasText: 'From E2E Bank to E2E Box' })).toContainText('300.50');
  await openMoney(page);
  await expect(account(page, 'E2E Bank')).toContainText('899.50');
  await expect(account(page, 'E2E Box')).toContainText('350.50');
  await total(page, '1,250.00');

  // Income recorded on another device.
  const bank = (await apiGet<{ clientId: string; name: string }[]>(request, '/accounts')).find((a) => a.name === 'E2E Bank')!;
  const pay = await apiPost<{ _id: string }>(request, '/categories/create', { title: `Pay ${Date.now()}`, icon: 'cash', color: '#15803d', type: 'income' });
  await apiPost(request, '/expenses', { description: 'E2E pay', amount: 100, category: pay._id, accountId: bank.clientId, date: new Date().toISOString() });

  // A second device shows the same money on Home without opening the money screen.
  const other = await (await browser.newContext()).newPage();
  await asReturningVisitor(other);
  await login(other, EMAIL);
  await expect(other.locator('app-home-page, app-home').locator('.mf-hero__amount').first()).toContainText('1,350.00', { timeout: 30_000 });
  await other.context().close();

  // An account that a transfer uses is not deleted.
  await openMoney(page);
  await expect(account(page, 'E2E Bank')).toContainText('999.50', { timeout: 30_000 });
  await account(page, 'E2E Box').click();
  await page.locator('app-account-form').getByText('Delete', { exact: true }).click();
  await expect(page.locator('ion-alert')).toContainText('1 transactions or transfers');
  await page.locator('ion-alert').getByRole('button', { name: 'Cancel' }).click();

  await page.goto('/accounts/transfers');
  await page.locator('app-transfers-page .option-delete').dispatchEvent('click');
  await openMoney(page);
  await expect(account(page, 'E2E Bank')).toContainText('1,300.00');
  await expect(account(page, 'E2E Box')).toContainText('50.00');

  await account(page, 'E2E Box').click();
  await page.locator('app-account-form').getByText('Delete', { exact: true }).click();
  await expect(account(page, 'E2E Box')).toHaveCount(0);
  await total(page, '1,300.00');
  await expect
    .poll(async () => (await apiGet<{ name: string; isDeleted: boolean }[]>(request, '/accounts')).find((a) => a.name === 'E2E Box')?.isDeleted)
    .toBe(true);
  // It stays gone once the sync that follows the deletion is over.
  await page.waitForTimeout(1500);
  await expect(account(page, 'E2E Box')).toHaveCount(0);
});
