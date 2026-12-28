import { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { apiDelete, apiGet, apiPost, login } from './support';

/** Leaves waiting messages in the phone's own inbox, as the capture bridge does. */
const leave = (page: Page, rows: Record<string, unknown>[]) =>
  page.evaluate(async (items) => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open('MadarFlowDB');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    const tx = db.transaction('captureInbox', 'readwrite');
    for (const i of items) tx.objectStore('captureInbox').put(i);
    await new Promise((ok) => (tx.oncomplete = ok));
    db.close();
  }, rows);

test('a captured payment becomes one expense even when tapped twice, a dismissed one becomes none, and the inbox empties', async ({ page, request }) => {
  await login(page, 'qa-user-pro@madarflow.test');
  const me = await apiGet<{ _id: string }>(request, '/user/me');
  const title = `Capture ${Date.now()}`;
  await apiPost(request, '/categories/create', { title, icon: 'card', color: '#15803d', type: 'outcome' });
  const at = new Date().toISOString();
  const row = { ownerUserId: me._id, origin: 'share', currency: 'EGP', type: 'outcome', occurredAt: at, createdAt: at, state: 'pending' };
  await leave(page, [
    { ...row, id: 'e2e-1', fingerprint: 'e2e-fp-1', amount: 77.25, title: 'E2E Metro', kind: 'purchase' },
    { ...row, id: 'e2e-2', fingerprint: 'e2e-fp-2', amount: 31, title: 'E2E Ad' },
    { ...row, id: 'e2e-3', fingerprint: 'e2e-fp-3', amount: 22.8, currency: 'USD', title: 'E2E Dollars', kind: 'purchase' },
  ]);
  const prices = { usdPer: { USD: 1, EGP: 50 }, goldUsdPerGram24: 100, updatedAt: at, ratesDate: '2026-12-10' };
  await page.route('**/vault/prices?*', (r) => r.fulfill({ json: { success: true, data: prices } }));

  await page.goto('/accounts/inbox');
  const inbox = page.locator('app-capture-inbox-page');
  const event = (text: string) => inbox.locator('.rv__event', { hasText: text });
  // the amount sits under the title, lined up with it
  const left = async (part: string) => Math.round((await event('E2E Metro').locator(part).boundingBox())!.x);
  await expect.poll(async () => (await left('.mf-amount__run')) - (await left('.mf-row__title'))).toBe(0);
  await event('E2E Metro').getByRole('button', { name: 'Add', exact: true }).dblclick();
  const form = page.locator('app-expense-form');
  await expect(form).toHaveCount(1);
  await form.getByText(title).first().click();
  await form.locator('.mf-form__submit').click();
  await expect(form).toHaveCount(0);
  await expect(event('E2E Metro')).toHaveCount(0);

  // paid in dollars: recorded as what it is worth, never as the same figure in pounds
  await event('E2E Dollars').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form.getByText('market rate on 2026-12-10')).toBeVisible();
  await form.getByText(title).first().click();
  await form.locator('.mf-form__submit').click();
  await expect(form).toHaveCount(0);

  // the same message is not offered again, and a dismissed one leaves nothing behind
  await event('E2E Ad').getByRole('button', { name: 'Dismiss' }).click();
  await expect(inbox.getByText('All caught up')).toBeVisible();
  await page.reload();
  await expect(inbox.getByText('All caught up')).toBeVisible();

  const saved = async () => (await apiGet<{ _id: string; amount: number; description: string }[]>(request, '/expenses')).filter((e) => e.description.startsWith('E2E '));
  await expect.poll(async () => (await saved()).filter((e) => [77.25, 31, 22.8, 1140].includes(e.amount)).map((e) => e.amount).sort()).toEqual([1140, 77.25]);
  for (const e of await saved()) if (e.amount === 77.25 || e.amount === 1140) await apiDelete(request, `/expenses/${e._id}`);
});
