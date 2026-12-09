import { Page, TestInfo, expect, test } from '@playwright/test';

// The same checks on a range of phones: the smallest folded screen, common sizes, a large phone,
// landscape, and a phone zoomed to 200% (half the CSS width, as a low-vision reader would see it).
// Each phone walks the home page, a sample board, the assistant and both tours.
const PHONES = [
  { name: 'Galaxy Z Fold, folded', width: 280, height: 653, scale: 3 },
  { name: 'iPhone SE', width: 375, height: 667, scale: 2 },
  { name: 'Pixel 7', width: 412, height: 915, scale: 2.625 },
  { name: 'iPhone 15 Pro Max', width: 430, height: 932, scale: 3 },
  { name: 'iPhone 15 in landscape', width: 852, height: 393, scale: 3 },
  { name: 'Pixel 7 zoomed to 200%', width: 206, height: 457, scale: 5.25 },
];

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('pinwall:p2p', 'off'));
});

/** Problems a reader would hit on this screen, as readable strings (empty when all is well). */
function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth + 1) {
      problems.push(
        `page scrolls sideways (${doc.scrollWidth}px wide on a ${doc.clientWidth}px screen)`,
      );
    }
    // Inside a sideways scroller (the column strip) things are meant to run off screen.
    const inScroller = (el: Element) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const x = getComputedStyle(p).overflowX;
        if (x === 'auto' || x === 'scroll') return true;
      }
      return false;
    };
    const label = (el: Element) =>
      (el.getAttribute('aria-label') || el.textContent || el.tagName)
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 40);
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (el.closest('.sr-only, [aria-hidden="true"]')) continue;
      if (!inScroller(el) && (r.left < -1 || r.right > innerWidth + 1)) {
        problems.push(`"${label(el)}" is cut off at the side`);
      }
      // WCAG 2.5.8: a target is at least 24 by 24 CSS pixels.
      if (el.matches('button, a[href]') && (r.width < 24 || r.height < 24)) {
        problems.push(
          `"${label(el)}" is too small to tap (${Math.round(r.width)}x${Math.round(r.height)})`,
        );
      }
    }
    return problems;
  });
}

async function snap(page: Page, info: TestInfo, name: string): Promise<void> {
  await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

/** Walks every step of the open tour; the card must stay fully on screen at each one. */
async function walkTour(page: Page, steps: number): Promise<void> {
  const card = page.getByRole('dialog');
  for (let i = 1; i <= steps; i++) {
    await expect(card).toContainText(`${i} of ${steps}`);
    await expect
      .poll(
        async () => {
          const box = await card.boundingBox();
          const view = page.viewportSize()!;
          return (
            box!.x >= 0 &&
            box!.y >= 0 &&
            box!.x + box!.width <= view.width &&
            box!.y + box!.height <= view.height + 1
          );
        },
        { message: `tour card on screen at step ${i}` },
      )
      .toBe(true);
    if (i < steps) await card.getByRole('button', { name: /Next/ }).click();
  }
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toBeHidden();
}

for (const phone of PHONES) {
  test.describe(phone.name, () => {
    test.use({
      viewport: { width: phone.width, height: phone.height },
      deviceScaleFactor: phone.scale,
      isMobile: true,
      hasTouch: true,
    });

    test('home page and its tour fit the screen', async ({ page }, info) => {
      await page.goto('./');
      await expect(page.getByLabel('Board name')).toBeVisible();
      expect(await layoutProblems(page)).toEqual([]);
      await snap(page, info, 'home');

      await page.getByRole('button', { name: 'Help: take a tour of this page' }).click();
      await walkTour(page, 8);
    });

    test('a board, the assistant and the board tour fit the screen', async ({ page }, info) => {
      await page.goto('./');
      await page.getByRole('button', { name: 'Open a sample retro' }).click();
      await expect(page.locator('app-note-card').first()).toBeVisible();
      expect(await layoutProblems(page)).toEqual([]);
      await snap(page, info, 'board');

      await page.getByRole('button', { name: 'Assistant' }).click();
      await expect(page.getByRole('heading', { name: 'Assistant' })).toBeVisible();
      expect(await layoutProblems(page)).toEqual([]);
      await snap(page, info, 'assistant');
      await page.getByRole('button', { name: 'Close the assistant' }).click();

      await page.getByRole('button', { name: 'Help: take a tour of this page' }).click();
      await walkTour(page, 13);
    });
  });
}
