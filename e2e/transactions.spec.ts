import { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { apiGet, login } from './support';

/** Open the transactions tab and wait until the list has finished loading. */
async function openTransactions(page: Page) {
  await page.goto('/transactions/list');
  await expect(page.getByRole('button', { name: /QA sample 1 /i })).toBeVisible({ timeout: 20_000 });
}

/** Open the create sheet from the tab bar (no navigation, so it also works offline). */
async function openCreateSheet(page: Page) {
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await expect(page.getByRole('heading', { name: 'New transaction' })).toBeVisible();
  // Ionic slots the sheet content outside the dialog element, so query the page, not the dialog.
  return page;
}

async function fillAndCreate(page: Page, description: string, amount: string) {
  const dialog = await openCreateSheet(page);
  await expect(dialog.getByRole('button', { name: 'Save expense', exact: true })).toBeDisabled();
  await dialog.locator('input[type="number"]').fill(amount);
  await dialog.getByRole('group', { name: 'Category' }).getByRole('button', { name: 'Food' }).click();
  await dialog.getByRole('textbox', { name: 'Description' }).fill(description);
  await expect(dialog.getByRole('button', { name: 'Save expense', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Save expense', exact: true }).click();
}

test('adding a transaction shows it immediately and stores it on the server', async ({ page, request }) => {
  const description = `E2E expense ${Date.now()}`;
  await login(page);
  await openTransactions(page);
  await fillAndCreate(page, description, '42.5');
  await expect(page.getByRole('button', { name: new RegExp(description) })).toBeVisible({ timeout: 20_000 });

  await expect
    .poll(async () => (await apiGet<{ description: string; amount: number }[]>(request, '/expenses')).find((e) => e.description === description)?.amount, { timeout: 30_000 })
    .toBe(42.5);
});

test('a transaction created offline is queued and synced when the connection returns', async ({ page, context, request }) => {
  const description = `E2E offline ${Date.now()}`;
  await login(page);
  await openTransactions(page);

  // Warm the lazily loaded sheet while online: the dev server is localhost, so going offline
  // would otherwise also block its JS chunks (a packaged/PWA build has them locally).
  await openCreateSheet(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'New transaction' })).toBeHidden();

  await context.setOffline(true);
  await fillAndCreate(page, description, '7');
  await expect(page.getByRole('button', { name: new RegExp(description) })).toBeVisible({ timeout: 20_000 });

  // While offline the server must not know about it yet (the API client uses its own, online, context).
  const before = await apiGet<{ description: string }[]>(request, '/expenses');
  expect(before.some((e) => e.description === description)).toBe(false);

  await context.setOffline(false);
  await expect
    .poll(async () => (await apiGet<{ description: string }[]>(request, '/expenses')).some((e) => e.description === description), { timeout: 60_000, intervals: [2000] })
    .toBe(true);

  // No duplicate after the sync.
  const after = await apiGet<{ description: string }[]>(request, '/expenses');
  expect(after.filter((e) => e.description === description)).toHaveLength(1);
});

test('the first tap on a category counts while the keyboard is open', async ({ page }) => {
  await login(page);
  await openTransactions(page);
  await openCreateSheet(page);
  await expect(page.locator('.mf-form__cancel')).toBeFocused(); // the sheet takes the focus once, a moment after it opens
  const amount = page.locator('input[type="number"]:not(.cloned-input)'); // Ionic copies a focused input for a moment
  await amount.fill('5');
  // the phone's keyboard closes when the amount loses the focus, and the form moves back down
  await amount.evaluate((input) =>
    input.addEventListener('blur', () => ((input.closest('form') as HTMLElement).style.paddingTop = '120px'))
  );
  await expect(amount).toBeFocused();
  const food = page.getByRole('group', { name: 'Category' }).getByRole('button', { name: 'Food' });
  await food.tap();
  await expect(food).toHaveAttribute('aria-pressed', 'true');
  // only Android's WebView moves the page behind the sheet when the keyboard opens, so this can only check the guard
  await expect(page.locator('ion-app')).toHaveCSS('overflow', 'clip');
  await expect(amount).not.toBeFocused(); // or the phone opens its keyboard again
  // with the form scrolled down, as the keyboard leaves it, Cancel is still in reach
  await page.setViewportSize({ width: 390, height: 520 });
  await page.getByRole('textbox', { name: 'Description' }).evaluate((field) => field.scrollIntoView({ block: 'start' }));
  await expect(page.locator('.mf-form__type')).not.toBeInViewport();
  await page.locator('.mf-form__cancel').click({ timeout: 5_000 });
  await expect(page.getByRole('heading', { name: 'New transaction' })).toBeHidden();
});

test('amount is required before a transaction can be created', async ({ page }) => {
  await login(page);
  await openTransactions(page);
  const dialog = await openCreateSheet(page);
  await dialog.getByRole('group', { name: 'Category' }).getByRole('button', { name: 'Food' }).click();
  await dialog.getByRole('textbox', { name: 'Description' }).fill('no amount');
  await expect(dialog.getByRole('button', { name: 'Save expense', exact: true })).toBeDisabled();
});
