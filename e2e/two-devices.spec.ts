import { APIRequestContext, Browser, Page } from '@playwright/test';
import { asReturningVisitor, expect, test } from './fixtures';
import { apiGet, apiPost, login } from './support';

/** Two signed-in devices of one account. The free plan allows a single device, so this is a paid one. */
const EMAIL = 'qa-user-pro@madarflow.test';

interface Row {
  description: string;
  amount: number;
}

const row = (page: Page, text: string) =>
  page.locator('ion-item-sliding', { hasText: text });

async function openTransactions(page: Page) {
  await page.goto('/transactions/list');
  await expect(page.locator('.mf-tabs__add')).toBeVisible({ timeout: 20_000 });
}

async function seed(request: APIRequestContext, description: string) {
  const category = await apiPost<{ _id: string }>(request, '/categories/create', {
    title: `Food ${Date.now()}`,
    icon: 'restaurant',
    color: '#c2410c',
    type: 'outcome',
  });
  await apiPost(request, '/expenses', {
    description,
    amount: 100,
    category: category._id,
    date: new Date().toISOString(),
  });
}

/** The edit and delete buttons sit behind a swipe. */
const swipeAction = (page: Page, description: string, action: 'edit' | 'delete') =>
  row(page, description).locator(`.option-${action}`).dispatchEvent('click');

async function edit(page: Page, description: string, amount: string) {
  await swipeAction(page, description, 'edit');
  await page.locator('input[type="number"]').fill(amount);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('input[type="number"]')).toHaveCount(0);
}

const amountOnServer = async (request: APIRequestContext, description: string) =>
  (await apiGet<Row[]>(request, '/expenses')).find((e) => e.description === description)?.amount;

async function twoDevices(a: Page, browser: Browser, request: APIRequestContext, description: string) {
  const context = await browser.newContext();
  const b = await context.newPage();
  await asReturningVisitor(b);
  await login(a, EMAIL);
  await seed(request, description);
  await login(b, EMAIL);
  for (const device of [a, b]) {
    await openTransactions(device);
    await expect(row(device, description)).toBeVisible({ timeout: 20_000 });
  }

  // Load the edit sheet while online: the dev server is not reachable offline.
  await swipeAction(a, description, 'edit');
  await expect(a.locator('input[type="number"]')).toHaveValue('100');
  await a.getByRole('button', { name: 'Cancel' }).click();
  await expect(a.locator('input[type="number"]')).toHaveCount(0);
  return b;
}

/** A comes back online, pushes, and is told that the other device got there first. */
async function reconnectToConflict(a: Page, request: APIRequestContext, description: string) {
  await a.context().setOffline(false);
  await expect
    .poll(async () => (await apiGet<{ localData: Row }[]>(request, '/sync/conflicts')).map((c) => c.localData.description), { timeout: 30_000 })
    .toEqual([description]);
  await a.goto('/settings/conflicts');
  const card = a.locator('.conflict-card', { hasText: description });
  await expect(card).toBeVisible({ timeout: 20_000 });
  return card;
}

test('both devices edit the same transaction: the user picks, and both end up equal', async ({ page: a, browser, request }) => {
  test.setTimeout(120_000);
  const description = `Two devices ${Date.now()}`;
  const b = await twoDevices(a, browser, request, description);

  await a.context().setOffline(true);
  await edit(a, description, '300');
  await edit(b, description, '200');
  expect(await amountOnServer(request, description)).toBe(200);

  const card = await reconnectToConflict(a, request, description);
  expect(await amountOnServer(request, description)).toBe(200); // nothing was overwritten silently
  await expect(card.locator('.yours')).toContainText('300');
  await expect(card.locator('.current')).toContainText('200');
  await expect(card.locator('.field-comparison')).toHaveCount(1); // only the amount differs

  await a.getByText('Keep my version').click();
  await expect(a.getByText("You're all caught up")).toBeVisible();
  expect(await amountOnServer(request, description)).toBe(300);

  for (const device of [a, b]) {
    await openTransactions(device);
    await expect(row(device, description)).toContainText('300');
  }
  await b.context().close();
});

test('one device deletes what the other is editing: the edit is offered, not lost', async ({ page: a, browser, request }) => {
  test.setTimeout(120_000);
  const description = `Deleted elsewhere ${Date.now()}`;
  const b = await twoDevices(a, browser, request, description);

  await a.context().setOffline(true);
  await edit(a, description, '300');
  await swipeAction(b, description, 'delete');
  await b.locator('ion-alert').getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => amountOnServer(request, description)).toBeUndefined();

  const card = await reconnectToConflict(a, request, description);
  await expect(card.locator('.current', { hasText: 'Deleted' })).toBeVisible();

  await a.getByText('Keep my version').click();
  await expect(a.getByText("You're all caught up")).toBeVisible();
  await openTransactions(b);
  await expect(row(b, description)).toContainText('300');
  await b.context().close();
});
