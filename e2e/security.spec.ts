import { Page, expect, test } from '@playwright/test';

// The Content-Security-Policy in src/index.html is strict, so a change that needs more (an inline
// script, a new host, eval) breaks quietly in production. These flows fail on any CSP violation.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    localStorage.setItem('pinwall:p2p', 'off');
    const seen: string[] = [];
    (window as unknown as { cspViolations: string[] }).cspViolations = seen;
    document.addEventListener('securitypolicyviolation', (e) =>
      seen.push(`${e.effectiveDirective} ${e.blockedURI}`),
    );
  });
});

const violations = (page: Page) =>
  page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);

test('the board and the assistant run under the CSP without violations', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open a sample retro' }).click();
  await expect(page.locator('app-note-card').first()).toBeVisible();

  await page.getByRole('button', { name: 'Assistant' }).click();
  await page.getByLabel('Sample history: 12 retros of a made-up team').check();
  await page.getByLabel('Ask about past retros').fill('What caused the flaky tests?');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.result').getByRole('heading', { name: 'Answer' })).toBeVisible();

  expect(await violations(page)).toEqual([]);
});

test.describe('with the service worker allowed', () => {
  test.use({ serviceWorkers: 'allow' });

  test('the service worker registers under the CSP', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'Open a sample retro' })).toBeVisible();
    const active = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return registration.active?.scriptURL ?? '';
    });
    expect(active).toMatch(/ngsw-worker\.js$/);
    expect(await violations(page)).toEqual([]);
  });
});

test('the CSP blocks an injected inline script', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
  });
  await expect.poll(() => violations(page)).toContainEqual(expect.stringMatching(/^script-src/));
  expect(await page.evaluate(() => (window as unknown as { injected?: boolean }).injected)).toBe(
    undefined,
  );
});
