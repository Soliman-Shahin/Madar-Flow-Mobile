import { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { apiDelete, apiGet, apiPost, login } from './support';

/**
 * Google and the Android half are stood in for; the screen, the backup, its lock (the key comes
 * from the server) and the restore are real.
 */
async function openWithDrive(page: Page, files: { id: string; createdTime: string; size: string; body: string }[]) {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': 'Location' };
  await page.route('https://www.googleapis.com/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const id = url.pathname.split('/files/')[1];
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (request.method() === 'POST') return route.fulfill({ headers: { ...headers, Location: 'https://www.googleapis.com/upload/session' } });
    if (request.method() === 'PUT') {
      const body = request.postData()!;
      files.unshift({ id: `copy${files.length}`, createdTime: new Date().toISOString(), size: String(body.length), body });
      return route.fulfill({ headers, json: files[0] });
    }
    if (id) return route.fulfill({ headers, body: files.find((f) => f.id === id)!.body });
    return route.fulfill({ headers, json: { files: files.map(({ body: _, ...file }) => file) } });
  });
  await page.goto('/settings/backup');
  await expect(page.locator('app-backup-restore')).toBeVisible();
  await page.evaluate(() => {
    const ng = (window as any).ng;
    const element = document.querySelector('app-backup-restore')!;
    const drive = ng.getComponent(element).drive;
    drive.supported = true;
    drive.google = { chooseAccount: async () => ({ account: 'someone@gmail.com' }), getToken: async () => ({ token: 'test' }) };
    drive.load();
    ng.applyChanges(ng.getComponent(element));
  });
}

test('Google Drive: connect, back up on its own, and bring a deleted transaction back', async ({ page, request }) => {
  test.setTimeout(120_000);
  const files: { id: string; createdTime: string; size: string; body: string }[] = [];
  await login(page, 'qa-user-pro@madarflow.test');
  const category = await apiPost<{ _id: string }>(request, '/categories/create', { title: 'Drive food', icon: 'restaurant', color: '#c2410c', type: 'outcome' });
  const expense = await apiPost<{ _id: string }>(request, '/expenses', { description: 'Drive lunch', amount: 100, category: category._id, date: new Date().toISOString() });

  await openWithDrive(page, files);
  await page.getByRole('button', { name: /Back up to Google Drive/ }).click();
  await expect(page.getByText('someone@gmail.com')).toBeVisible();
  await expect.poll(() => files.length, { timeout: 60_000 }).toBe(1);
  expect(JSON.parse(files[0].body).encrypted).toBe(true);
  expect(files[0].body).not.toContain('Drive lunch');

  await apiDelete(request, `/expenses/${expense._id}`);
  await page.getByRole('button', { name: /Tap to restore/ }).click();
  await page.locator('ion-alert').getByRole('button', { name: 'Restore' }).click();
  const lunches = async () => (await apiGet<{ _id: string; description: string }[]>(request, '/expenses')).filter((e) => e.description === 'Drive lunch');
  await expect.poll(async () => (await lunches()).length, { timeout: 40_000 }).toBe(1);
  await apiDelete(request, `/expenses/${(await lunches())[0]._id}`);
});
