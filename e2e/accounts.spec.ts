import { Page } from '@playwright/test';
import { asReturningVisitor, expect, test } from './fixtures';
import { apiGet, apiPost, login } from './support';

/** A paid account: it may use a second device. */
const EMAIL = 'qa-user-pro@madarflow.test';

const account = (page: Page, name: string) =>
  page.locator('app-money-page .mp__bank, app-money-page ion-item', { hasText: name });

const total = (page: Page, amount: string) =>
  expect(page.locator('app-money-page .mf-hero__amount')).toContainText(amount);

async function openMoney(page: Page) {
  await page.goto('/money');
  await expect(page.getByRole('heading', { name: 'My accounts' })).toBeVisible({ timeout: 20_000 });
}

async function addAccount(page: Page, kind: string, name: string, balance: string) {
  await page.getByRole('button', { name: 'Add account' }).first().click();
  await page.getByRole('radio', { name: kind }).click();
  // its look comes from a shared style file: once lost, the kinds were bare browser buttons
  await expect(page.getByRole('radio', { name: kind })).toHaveCSS('min-height', '40px');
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
  await page.getByRole('link', { name: /Statement/ }).click();
  await expect(page).toHaveURL(/transactions/);
  await expect(page.locator('app-transactions-list .acct-select')).toContainText(/E2E (Bank|Box)/);
  // back inside the app: a reload would spend one of the few session renewals the whole suite shares
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'My accounts' })).toBeVisible();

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
  await page.locator('ion-alert').getByRole('button', { name: 'Delete' }).click();
  await expect(account(page, 'E2E Box')).toHaveCount(0);
  await total(page, '1,300.00');
  await expect
    .poll(async () => (await apiGet<{ name: string; isDeleted: boolean }[]>(request, '/accounts')).find((a) => a.name === 'E2E Box')?.isDeleted)
    .toBe(true);
  // It stays gone once the sync that follows the deletion is over.
  await page.waitForTimeout(1500);
  await expect(account(page, 'E2E Box')).toHaveCount(0);
});

test('a credit card counts as a debt: when added, when spent on, when paid, and when an old account is corrected', async ({ page, request }) => {
  test.setTimeout(150_000);
  await login(page);
  await openMoney(page);
  const form = page.locator('app-account-form');
  // Ionic shows a copy of a field while it scrolls to it
  const limit = form.locator('input[name="limit"]:not(.cloned-input)');
  const name = form.locator('input[name="name"]:not(.cloned-input)');
  const balance = page.locator('#af-balance input:not(.cloned-input)');
  const save = (label: string) => form.getByRole('button', { name: label, exact: true });

  await addAccount(page, 'Bank', 'Card Bank', '3,000');

  // Swapped numbers would invent money, so they are refused.
  await page.getByRole('button', { name: 'Add account' }).first().click();
  await page.getByRole('radio', { name: 'Credit card' }).click();
  await balance.fill('10,000');
  await limit.fill('8,500');
  await name.fill('My Visa');
  await expect(save('Create')).toBeDisabled();
  await balance.fill('8,500');
  await limit.fill('10,000');
  await expect(page.locator('#af-balance-hint')).toContainText('1,500.00');
  await save('Create').click();
  await expect(form).toHaveCount(0);
  await expect(account(page, 'My Visa')).toContainText('−1,500.00');
  await total(page, '1,500.00');

  // Spending on the card adds to the debt.
  let visa: string | undefined;
  await expect
    .poll(async () => (visa = (await apiGet<{ clientId: string; name: string }[]>(request, '/accounts')).find((a) => a.name === 'My Visa')?.clientId))
    .toBeTruthy();
  const shop = await apiPost<{ _id: string }>(request, '/categories/create', { title: `Card ${Date.now()}`, icon: 'card', color: '#c2410c', type: 'outcome' });
  await apiPost(request, '/expenses', { description: 'On the card', amount: 200.5, category: shop._id, accountId: visa, date: new Date().toISOString() });
  await openMoney(page);
  await expect(account(page, 'My Visa')).toContainText('−1,700.50', { timeout: 30_000 });
  await total(page, '1,299.50');

  // Paying it moves money, and changes no total.
  await page.goto('/accounts/transfers');
  await page.getByRole('button', { name: 'New transfer' }).click();
  await page.locator('app-transfer-form input[type="number"]').fill('700.5');
  await page.locator('app-transfer-form').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('app-transfers-page ion-item', { hasText: 'From Card Bank to My Visa' })).toContainText('700.50');
  await openMoney(page);
  await expect(account(page, 'My Visa')).toContainText('−1,000.00');
  await total(page, '1,299.50');

  // Renaming it leaves the debt alone; typing both numbers again sets it, whatever was recorded before.
  await account(page, 'My Visa').click();
  await name.fill('Visa 2');
  await save('Save').click();
  await expect(account(page, 'Visa 2')).toContainText('−1,000.00');
  await account(page, 'Visa 2').click();
  await balance.fill('9,400');
  await limit.fill('10,000');
  await save('Save').click();
  await expect(account(page, 'Visa 2')).toContainText('−600.00');
  await total(page, '1,699.50');

  // Correcting a bank account or debit card with records on it: it shows today's balance, and then holds what is typed.
  await account(page, 'Card Bank').click();
  await expect(balance).toHaveValue('2299.5');
  await balance.fill('2,250');
  await save('Save').click();
  await expect(account(page, 'Card Bank')).toContainText('2,250.00');
  await total(page, '1,650.00');

  // A card once kept as a bank account with its available amount: 2,299.50 here, 500 of it owed.
  await account(page, 'Card Bank').click();
  await page.getByRole('radio', { name: 'Credit card' }).click();
  await balance.fill('2,299.50');
  await limit.fill('2,799.50');
  await save('Save').click();
  await expect(account(page, 'Card Bank')).toContainText('−500.00');
  await expect(page.locator('app-money-page .mf-hero__amount')).toContainText('−1,100.00');
});
