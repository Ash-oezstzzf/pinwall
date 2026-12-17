import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// "Ask about past retros" on the demo model (the default): keyword search plus a word-matching
// stand-in for the model, so the whole flow runs fast and offline.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('pinwall:p2p', 'off'));
});

const column = (page: Page, name: string) =>
  page.locator('app-board-column').filter({ has: page.getByRole('heading', { name }) });

async function openAssistant(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(page.getByRole('heading', { name: 'Assistant', level: 2 })).toBeFocused();
}

test('answers from the sample history and shows the notes it cites', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open a sample retro' }).click();
  await expect(column(page, 'Went well').locator('app-note-card')).toHaveCount(3);
  await openAssistant(page);

  await page.getByLabel('Sample history: 12 retros of a made-up team').check();
  await page.getByLabel('Ask about past retros').fill('What caused the flaky tests?');
  await page.getByRole('button', { name: 'Search', exact: true }).click();

  const result = page.locator('.result');
  await expect(result.getByRole('heading', { name: 'Answer', level: 3 })).toBeVisible();
  await expect(result).toContainText('Searched 199 notes by keywords (BM25)');
  const sources = result.getByRole('list').getByRole('button');
  await expect(sources.first()).toHaveText(/Sprint \d+ retro · /);
  await expect(sources.first()).toHaveAttribute('aria-expanded', 'false');
  await sources.first().click();
  await expect(sources.first()).toHaveAttribute('aria-expanded', 'true');
  await expect(result.locator('blockquote')).toContainText(/flaky/i);

  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
  const axe = await new AxeBuilder({ page }).include('.assistant').withTags(tags).analyze();
  expect(axe.violations).toEqual([]);

  // A question the notes can't answer says so, with no sources.
  await page.getByLabel('Ask about past retros').fill('Zebra crossing permits?');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(result).toContainText('Not in the notes.');
  await expect(result.getByRole('heading', { name: 'Sources' })).toHaveCount(0);
});

test('searches boards on this device, routed from free text, and highlights a cited note', async ({
  page,
}) => {
  // An earlier board with one note about a flaky test.
  await page.goto('./');
  await page.getByLabel('Board name').fill('Sprint 40 retro');
  await page.getByRole('button', { name: /Create board/ }).click();
  await expect(page.getByLabel('Board name')).toHaveValue('Sprint 40 retro');
  await page.getByLabel('New note in To improve').fill('The flaky login test blocked the release');
  await page.getByLabel('New note in To improve').press('Enter');
  await expect(column(page, 'To improve').locator('textarea.text')).toHaveValue(
    'The flaky login test blocked the release',
  );

  // Today's board, which has its own note about a flaky test.
  await page.goto('./');
  await page.getByRole('button', { name: 'Open a sample retro' }).click();
  await expect(column(page, 'Went well').locator('app-note-card')).toHaveCount(3);
  await openAssistant(page);
  await expect(page.getByLabel(/This board and 1 other board on this device/)).toBeChecked();

  await page
    .getByLabel('Or ask in your own words')
    .fill('What did we say about flaky tests before?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  const result = page.locator('.result');
  await expect(result).toContainText('Routed to: Searching past retros');
  await expect(result).toContainText('Searched 8 notes by keywords (BM25)');

  // The note from the other board links to it; the one on this board lights up there.
  const sources = result.getByRole('list').getByRole('button');
  const earlier = sources.filter({ hasText: 'Sprint 40 retro · To improve' });
  await earlier.click();
  await expect(result.getByRole('link', { name: 'Open Sprint 40 retro' })).toBeVisible();

  const here = sources.filter({ hasNotText: 'Sprint 40 retro' }).first();
  await here.click();
  await expect(result).toContainText('Highlighted on this board.');
  const lit = page.locator('app-note-card.spotlight');
  await expect(lit).toHaveCount(1);
  await expect(lit.locator('textarea.text')).toHaveValue(/flaky/i);
  await expect(lit.locator('.grip')).toBeFocused();
  await expect(lit).toHaveCount(0, { timeout: 5000 });
});
