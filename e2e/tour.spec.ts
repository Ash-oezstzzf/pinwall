import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('pinwall:p2p', 'off'));
});

const help = (page: Page) => page.getByRole('button', { name: 'Help: take a tour of this page' });
const tour = (page: Page) => page.getByRole('dialog');
const heading = (page: Page) => page.locator('#tour-title');

test('the home tour walks through the page and gives focus back at the end', async ({ page }) => {
  await page.goto('./');
  // A dot invites first-time visitors.
  await expect(help(page)).toHaveClass(/fresh/);
  await help(page).click();

  await expect(tour(page)).toBeVisible();
  await expect(tour(page)).toHaveAccessibleName('Welcome to Pinwall');
  await expect(heading(page)).toBeFocused();
  await expect(tour(page)).toContainText('1 of 8');

  // Next by button, back and forward by arrow keys.
  await tour(page).getByRole('button', { name: /Next/ }).click();
  await expect(heading(page)).toHaveText('Name your board');
  await page.keyboard.press('ArrowLeft');
  await expect(heading(page)).toHaveText('Welcome to Pinwall');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(heading(page)).toHaveText('Pick a starting layout');
  // The highlighted element is the one the step talks about (once the spotlight has slid there).
  await expect
    .poll(async () => {
      const hole = await page.locator('app-tour .hole').boundingBox();
      const templates = await page.locator('[data-tour="templates"]').boundingBox();
      return Math.abs(hole!.y - templates!.y);
    })
    .toBeLessThan(12);

  // Esc ends it; focus returns to the help button and the dot is gone for good.
  await page.keyboard.press('Escape');
  await expect(tour(page)).toBeHidden();
  await expect(help(page)).toBeFocused();
  await expect(help(page)).not.toHaveClass(/fresh/);
  await page.reload();
  await expect(help(page)).not.toHaveClass(/fresh/);
});

test('the home tour can carry on into a sample board', async ({ page }) => {
  await page.goto('./');
  await help(page).click();
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight');
  await expect(heading(page)).toHaveText('Help is always here');
  await tour(page).getByRole('button', { name: 'Tour a sample board' }).click();

  await expect(page).toHaveURL(/\/b\//);
  await expect(heading(page)).toHaveText('This is your board');
  await expect(tour(page)).toContainText('1 of 13');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await expect(heading(page)).toHaveText('Work with notes');
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
  await expect(heading(page)).toHaveText("That's the tour");
  await tour(page).getByRole('button', { name: 'Finish' }).click();
  await expect(tour(page)).toBeHidden();
});

test('steps for things the board does not show yet are skipped', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Board name').fill('Empty one');
  await page.getByRole('button', { name: /Create board/ }).click();
  await expect(page).toHaveURL(/\/b\//);
  await expect(page.getByLabel('Board name')).toHaveValue('Empty one');
  await help(page).click();
  // No notes yet, so "Work with notes" is left out.
  await expect(tour(page)).toContainText('1 of 12');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await expect(heading(page)).toHaveText('Columns');
});

test('focus stays inside the tour card', async ({ page }) => {
  await page.goto('./');
  await help(page).click();
  await page.keyboard.press('ArrowRight');
  await expect(heading(page)).toHaveText('Name your board');
  await expect(heading(page)).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('app-tour'))).toBe(true);
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`the tour has no axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('./');
    await page.getByRole('button', { name: 'Open a sample retro' }).click();
    await expect(page.locator('app-note-card')).toHaveCount(7);
    await help(page).click();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await expect(heading(page)).toHaveText('Work with notes');
    const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
    const result = await new AxeBuilder({ page }).include('app-tour').withTags(tags).analyze();
    expect(result.violations).toEqual([]);
  });
}
