import { test as base, expect, Page } from '@playwright/test';

/**
 * Base test: a returning visitor. The first-run onboarding overlay covers the whole app and
 * re-appears whenever its stored version changes, so the "already completed" state is seeded
 * before the app boots (keys mirror OnboardingService: madarflow_onboarding_status / madarflow_app_version).
 * Tests of the onboarding itself should use `freshVisitorTest`.
 */
const ONBOARDING_VERSION = '1.0.1'; // keep in sync with OnboardingService.checkVersionUpdate

/** Also for a page of a second context (another device). */
export async function asReturningVisitor(page: Page): Promise<void> {
  await page.addInitScript((version) => {
    try {
      localStorage.setItem('madarflow_onboarding_status', JSON.stringify({ steps: [], currentStep: 0, isCompleted: true, isSkipped: false }));
      localStorage.setItem('madarflow_app_version', JSON.stringify(version));
      // Consent question already answered: its sheet covers every screen (key from TelemetryService).
      localStorage.setItem('madarflow_telemetry_consent', JSON.stringify('declined'));
    } catch { /* storage unavailable */ }
  }, ONBOARDING_VERSION);
  // Dev builds open the live-updates socket on the staging host: tests must stay local.
  await page.routeWebSocket(/railway\.app/, (ws) => ws.close());
}

export const test = base.extend({
  page: async ({ page }, use) => {
    await asReturningVisitor(page);
    await use(page);
  },
});

export const freshVisitorTest = base;
export { expect };
