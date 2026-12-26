import { Page } from '@playwright/test';
import * as axe from 'axe-core';
import { expect, test } from './fixtures';
import { apiPost, login } from './support';

/** Every screen: English on light, Arabic on dark, and a server that answers every call with an error. */
const GUEST = ['/home', '/auth/login', '/auth/signup', '/auth/forgot-password', '/auth/reset-password?token=x', '/legal/terms', '/legal/privacy', '/help'];
const USER = [
  '/home', '/transactions/list', '/categories/list', '/categories/create', '/profile', '/money', '/recurring', '/budgets', '/vault',
  '/accounts/capture-apps', '/accounts/transfers', '/accounts/inbox', '/settings/list', '/settings/sync', '/settings/conflicts',
  '/settings/backup', '/settings/export', '/settings/shortcuts', '/settings/smart-tracking', '/settings/notification-preferences',
  '/settings/delete-account', '/settings/sessions', '/help', '/subscription', '/notifications', '/legal/terms',
];
/** Not used by the other specs, so what is added here is in nobody's way. */
const EMAIL = 'qa-user-premium@madarflow.test';
const RAW_KEY = /\b[A-Z][A-Z0-9_]{2,}\.[A-Z][A-Z0-9_]{2,}(\.[A-Z0-9_]+)*\b/;
// Ionic's own markup: icons inside named buttons, a select inside a tappable row, long names over short visible text.
const NOT_CHECKED = ['role-img-alt', 'nested-interactive', 'label-content-name-mismatch', 'scrollable-region-focusable'];

/** Moves inside the running app, the way a tap does: each reload costs a token renewal, and the server limits those. */
async function open(page: Page, path: string): Promise<void> {
  await page.evaluate((p) => {
    history.pushState({}, '', p);
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, path);
  await page.waitForTimeout(1500);
}

async function problems(page: Page, path: string, rtl: boolean): Promise<string[]> {
  const found: string[] = [];
  const url = new URL(page.url()).pathname;
  if (url !== path.split('?')[0]) found.push(`opened ${url}`);
  const seen = await page.evaluate(() => ({
    dir: document.documentElement.dir,
    text: document.body.innerText,
    overflow: document.documentElement.scrollWidth - innerWidth,
    // ion-icon mirrors arrows by itself in RTL; a transform on top turns them back
    turned: Array.from(document.querySelectorAll('.ion-page:not(.ion-page-hidden) ion-icon[name*="chevron"], .ion-page:not(.ion-page-hidden) ion-icon[name*="arrow"]'))
      .filter((i) => getComputedStyle(i).transform.startsWith('matrix(-1')).length,
  }));
  if ((seen.dir === 'rtl') !== rtl) found.push(`direction ${seen.dir}`);
  if (RAW_KEY.test(seen.text)) found.push(`untranslated ${seen.text.match(RAW_KEY)![0]}`);
  if (seen.overflow > 1) found.push(`wider than the screen by ${seen.overflow}px`);
  if (seen.turned) found.push('arrow mirrored twice');
  await page.evaluate(axe.source);
  const violations = await page.evaluate(
    async (off) => {
      const rules = Object.fromEntries(off.map((id) => [id, { enabled: false }]));
      // a message caught while it fades in or out reads as low contrast: put it at the end of its fade first
      for (const toast of Array.from(document.querySelectorAll('ion-toast'))) toast.shadowRoot?.getAnimations().forEach((x) => x.finish());
      const run = await (window as any).axe.run(document, { resultTypes: ['violations'], rules });
      return run.violations
        .filter((v: any) => v.impact === 'serious' || v.impact === 'critical')
        .map((v: any) => `${v.id}: ${v.nodes[0].target.join(' ')}`);
    },
    NOT_CHECKED
  );
  return [...found, ...violations].map((p) => `${path}: ${p}`);
}

for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']] as const) {
  const setUp = async (page: Page) => {
    await page.goto('/auth/login');
    if (lang === 'ar') await page.getByRole('button', { name: /العربية|Arabic/ }).first().click();
    await page.evaluate((t) => localStorage.setItem('theme', t), theme);
  };

  test(`signed-out screens, ${lang} ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await setUp(page);
    const all: string[] = [];
    await page.goto('/home');
    for (const path of GUEST) {
      await open(page, path);
      all.push(...(await problems(page, path, lang === 'ar')));
    }
    expect(all).toEqual([]);
  });

  test(`signed-in screens, ${lang} ${theme}, also when the server fails`, async ({ page }) => {
    test.setTimeout(300_000);
    const missing: string[] = [];
    page.on('response', (r) => {
      if (r.status() === 404 && r.url().includes('/svg/')) missing.push(`icon ${r.url()}`);
    });
    await setUp(page);
    await login(page, EMAIL);
    const { _id } = await apiPost(page.request, '/categories/create', { title: `Screens ${lang}`, icon: 'cart', color: '#E57373', type: 'outcome' });
    await apiPost(page.request, '/expenses', { description: 'Weekly shopping at the big supermarket near the office', amount: 120.5, category: _id, date: new Date().toISOString() });
    await page.goto('/home');
    await page.waitForTimeout(2500);
    const all: string[] = [];
    for (const path of USER) {
      await open(page, path);
      all.push(...(await problems(page, path, lang === 'ar')));
    }
    await page.route('**/api/v1/**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false}' }));
    for (const path of USER) {
      await open(page, path);
      all.push(...(await problems(page, path, lang === 'ar')).map((p) => `server down, ${p}`));
    }
    expect([...all, ...missing]).toEqual([]);
  });
}

test('gold counts in the total without opening the vault first', async ({ page }) => {
  const now = new Date().toISOString();
  const gold = { clientId: 'ast_screens_gold', status: 'held', note: null, soldAt: null, saleAmount: null, type: 'gold', name: 'Bar', details: { grams: 10, karat: 24, form: 'bar', pricePerGram: 4000 }, cost: { amount: 40000, currency: 'EGP' }, purchasedAt: now, updatedAt: now, isDeleted: false };
  await page.route('**/api/v1/vault/assets', (r) => r.fulfill({ json: { success: true, data: [gold] } }));
  await page.route('**/api/v1/vault/prices', (r) => r.fulfill({ json: { success: true, data: { usdPer: { USD: 1, EGP: 50 }, goldUsdPerGram24: 100, updatedAt: now } } }));
  await login(page, EMAIL);
  await page.goto('/money');
  // 10 g x 100 USD x 50
  await expect(page.locator('app-money-page')).toContainText('50,000.00', { timeout: 20_000 });
  await expect(page.locator('app-money-page')).not.toContainText('without a price');
});
