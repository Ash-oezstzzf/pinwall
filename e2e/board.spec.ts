import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// Peer-to-peer sync stays off in tests: pages of one browser context sync through BroadcastChannel,
// the same code path two tabs use, and nothing reaches the public relays.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('pinwall:p2p', 'off'));
});

async function createBoard(page: Page, title = 'Sprint 14 retro'): Promise<void> {
  await page.goto('./');
  await page.getByLabel('Board name').fill(title);
  await page.getByRole('button', { name: /Create board/ }).click();
  await expect(page).toHaveURL(/\/b\/[1-9A-HJ-NP-Za-km-z]{12}#[1-9A-HJ-NP-Za-km-z]{22}$/);
  await expect(page.getByLabel('Board name')).toHaveValue(title);
}

const column = (page: Page, name: string) =>
  page.locator('app-board-column').filter({ has: page.getByRole('heading', { name }) });

async function addNote(page: Page, columnName: string, text: string): Promise<void> {
  await page.getByLabel(`New note in ${columnName}`).fill(text);
  await page.getByLabel(`New note in ${columnName}`).press('Enter');
  await expect(column(page, columnName).locator('textarea.text').first()).toHaveValue(text);
}

test('creates a board from a template and keeps notes after a reload', async ({ page }) => {
  await createBoard(page);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'Went well',
    'To improve',
    'Action items',
  ]);
  await addNote(page, 'Went well', 'Demo day went smoothly');
  await expect(page.getByText('This browser', { exact: true })).toBeVisible();

  const note = column(page, 'Went well').locator('app-note-card').first();
  await note.getByRole('button', { name: /Vote for this note/ }).click();
  await expect(note.getByRole('button', { name: /Remove your vote\. 1 vote/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.reload();
  await expect(column(page, 'Went well').locator('textarea.text')).toHaveValue(
    'Demo day went smoothly',
  );
  await expect(page.getByRole('button', { name: /Remove your vote/ })).toBeVisible();

  await page.goto('./');
  await expect(page.getByRole('link', { name: /Sprint 14 retro/ })).toBeVisible();
});

test('two tabs of one board stay in sync', async ({ page, context }) => {
  await createBoard(page, 'Shared board');
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByLabel('Board name')).toHaveValue('Shared board');

  await addNote(page, 'To improve', 'Reviews wait too long');
  const remote = column(other, 'To improve').locator('textarea.text').first();
  await expect(remote).toHaveValue('Reviews wait too long');

  // Typing in one tab shows in the other, character by character.
  await remote.click();
  await remote.press('End');
  await remote.pressSequentially('!');
  await expect(column(page, 'To improve').locator('textarea.text').first()).toHaveValue(
    'Reviews wait too long!',
  );

  await other.getByLabel('Board name').fill('Renamed together');
  await other.getByLabel('Board name').press('Enter');
  await expect(page.getByLabel('Board name')).toHaveValue('Renamed together');
});

test('moves notes with the keyboard and undoes the move', async ({ page }) => {
  await createBoard(page);
  await addNote(page, 'Went well', 'Move me');
  const grip = page.getByRole('button', { name: /Move note\. Note 1 in Went well/ });
  await grip.focus();
  await page.keyboard.press('ArrowRight');
  await expect(column(page, 'To improve').locator('textarea.text')).toHaveValue('Move me');
  await expect(
    page.getByRole('button', { name: /Move note\. Note 1 in To improve/ }),
  ).toBeFocused();
  await expect(page.locator('.cdk-live-announcer-element')).toContainText('Moved to To improve');

  await page.keyboard.press('Control+z');
  await expect(column(page, 'Went well').locator('textarea.text')).toHaveValue('Move me');
  await expect(column(page, 'To improve').locator('textarea.text')).toHaveCount(0);
});

test('moves notes by dragging', async ({ page }) => {
  await createBoard(page);
  await addNote(page, 'Went well', 'Drag me');
  const grip = page.getByRole('button', { name: /Move note\. Note 1 in Went well/ });
  const target = column(page, 'Action items').locator('.cards');
  const from = (await grip.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 20, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 12 });
  await page.mouse.up();
  await expect(column(page, 'Action items').locator('textarea.text')).toHaveValue('Drag me');
});

test('deletes a note from its menu and brings it back', async ({ page }) => {
  await createBoard(page);
  await addNote(page, 'Went well', 'Short-lived');
  await page.getByRole('button', { name: /Options for note/ }).click();
  await page.getByRole('menuitem', { name: 'Delete note' }).click();
  await expect(column(page, 'Went well').locator('app-note-card')).toHaveCount(0);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(column(page, 'Went well').locator('textarea.text')).toHaveValue('Short-lived');
});

test('changes colour, sorts by votes and exports Markdown', async ({ page }) => {
  await createBoard(page, 'Export me');
  await addNote(page, 'Went well', 'Fewer votes');
  await addNote(page, 'Went well', 'More votes');
  const notes = column(page, 'Went well').locator('app-note-card');
  await notes
    .nth(1)
    .getByRole('button', { name: /Vote for this note/ })
    .click();
  await page.getByRole('button', { name: 'Most votes first' }).click();
  await expect(notes.first().locator('textarea.text')).toHaveValue('Fewer votes');
  await page.getByRole('button', { name: 'Most votes first' }).click();
  await expect(notes.first().locator('textarea.text')).toHaveValue('More votes');
  await page.getByRole('button', { name: 'Most votes first' }).click();
  // Wait for the re-sort, or "first" can still be the previous first note when the menu opens.
  await expect(notes.first().locator('textarea.text')).toHaveValue('Fewer votes');

  await notes
    .first()
    .getByRole('button', { name: /Options for note/ })
    .click();
  await page.getByRole('menuitemradio', { name: 'Mint' }).click();
  await expect(notes.first().locator('.note')).toHaveClass(/note-mint/);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('export-me.md');
});

test('adds, renames and deletes a column', async ({ page }) => {
  await createBoard(page);
  await page.getByRole('button', { name: 'Column', exact: true }).click();
  await page.getByRole('button', { name: 'Options for column New column' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Column name').fill('Shout-outs');
  await page.getByLabel('Column name').press('Enter');
  await expect(page.getByRole('heading', { name: 'Shout-outs' })).toBeVisible();

  await page.getByRole('button', { name: 'Options for column Shout-outs' }).click();
  await page.getByRole('menuitem', { name: 'Delete column' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete column' }).click();
  await expect(page.getByRole('heading', { name: 'Shout-outs' })).toHaveCount(0);
});

test('explains a link without its key, and unknown pages', async ({ page }) => {
  await page.goto('./b/abcdefghijkm');
  await expect(page.getByRole('heading', { name: 'This link is missing its key' })).toBeVisible();
  await page.goto('./nowhere');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page fell off the wall.');
});

test("reveal mode hides other people's notes until someone reveals them", async ({ page }) => {
  await createBoard(page, 'Blind retro');
  await addNote(page, 'Went well', 'Ana: the release went smoothly');

  // Become a different person in this browser: a new profile id, as on someone else's laptop.
  await page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('pinwall:profile')!);
    localStorage.setItem(
      'pinwall:profile',
      JSON.stringify({ ...profile, id: 'someone-else-0001', name: 'Ben' }),
    );
  });
  await page.reload();
  await expect(column(page, 'Went well').locator('textarea.text')).toHaveValue(
    'Ana: the release went smoothly',
  );

  await page.getByRole('button', { name: 'Hide notes' }).click();
  await expect(page.getByText('Notes are hidden.', { exact: true })).toBeVisible();
  await expect(page.getByText('1 note from others is waiting.')).toBeVisible();
  const hidden = column(page, 'Went well').locator('app-note-card').first();
  await expect(hidden.getByRole('article', { name: /^Hidden note 1 in Went well/ })).toBeVisible();
  await expect(hidden.getByText('Hidden until the notes are revealed')).toBeVisible();
  // The text is not in the page at all, not just blurred.
  await expect(page.locator('body')).not.toContainText('release went smoothly');
  await expect(hidden.locator('textarea.text')).toHaveValue('');
  await expect(hidden.getByRole('button', { name: /Vote for this note/ })).toBeDisabled();

  // Your own new notes stay readable to you.
  await addNote(page, 'To improve', 'Ben: too many meetings');
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
  expect((await new AxeBuilder({ page }).withTags(tags).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Reveal now' }).click();
  await expect(page.getByText('Notes are hidden.', { exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Hide notes' })).toBeVisible();
  await expect(column(page, 'Went well').locator('textarea.text')).toHaveValue(
    'Ana: the release went smoothly',
  );
  await expect(
    column(page, 'Went well').getByRole('button', { name: /Vote for this note/ }),
  ).toBeEnabled();
});

test('the retro timer counts down for everyone and says when time is up', async ({
  page,
  context,
}) => {
  // A controllable clock for both tabs, so the test can jump ahead instead of waiting minutes.
  await context.clock.install();
  await createBoard(page, 'Timed retro');
  await addNote(page, 'Went well', 'Pairing on the release');

  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByLabel('Board name')).toHaveValue('Timed retro');

  await page.getByRole('button', { name: 'Timer', exact: true }).click();
  const bar = page.getByRole('region', { name: 'Retro timer' });
  await expect(bar).toContainText('Start a countdown that everyone on the board sees');
  await bar.getByRole('button', { name: '3 min' }).click();
  await expect(bar.getByRole('timer')).toHaveText('3:00');
  await expect(bar).toContainText('left of 3 minutes');
  await expect(page.getByRole('button', { name: 'Timer', exact: true })).toBeDisabled();

  // The other tab sees the same countdown, and can add time for everyone.
  const otherBar = other.getByRole('region', { name: 'Retro timer' });
  await expect(otherBar.getByRole('timer')).toHaveText(/^[23]:\d\d$/);
  await otherBar.getByRole('button', { name: '+1 min' }).click();
  await expect(bar).toContainText('left of 4 minutes');

  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
  expect((await new AxeBuilder({ page }).withTags(tags).analyze()).violations).toEqual([]);

  // Undo takes back your last note, not the timer everyone is watching.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await expect(column(page, 'Went well').locator('app-note-card')).toHaveCount(0);
  await expect(bar.getByRole('timer')).toBeVisible();

  await context.clock.fastForward('04:05');
  await expect(bar).toContainText('Time’s up.');
  await expect(otherBar).toContainText('Time’s up.');
  await expect(bar.getByRole('timer')).toHaveCount(0);

  await otherBar.getByRole('button', { name: 'Clear timer' }).click();
  await expect(bar).toBeHidden();
  await expect(page.getByRole('button', { name: 'Timer', exact: true })).toBeEnabled();
});

test('a board this browser has never seen waits for someone who has it', async ({ page }) => {
  await page.goto('./b/abcdefghijkm#abcdefghijkmnopqrstuvw');
  await expect(
    page.getByRole('heading', { name: 'Waiting for someone who has this board' }),
  ).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`has no axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('./');
    await page.getByRole('button', { name: 'Open a sample retro' }).click();
    await expect(column(page, 'Went well').locator('app-note-card')).toHaveCount(3);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // The global stylesheet really applies under the CSP (an unstyled page would pass axe).
    await expect(page.locator('body')).toHaveCSS('font-family', /Space Grotesk/);
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      theme === 'dark' ? 'rgb(23, 22, 28)' : 'rgb(243, 238, 227)',
    );
    const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
    const board = await new AxeBuilder({ page }).withTags(tags).analyze();
    expect(board.violations).toEqual([]);

    await page
      .getByRole('button', { name: /Options for note/ })
      .first()
      .click();
    const menu = await new AxeBuilder({ page }).include('.menu').withTags(tags).analyze();
    expect(menu.violations).toEqual([]);
    await page.keyboard.press('Escape');

    await page.goto('./');
    const home = await new AxeBuilder({ page }).withTags(tags).analyze();
    expect(home.violations).toEqual([]);
  });
}

test('fits a phone screen: only the column strip scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open a sample retro' }).click();
  await expect(column(page, 'Went well').locator('app-note-card')).toHaveCount(3);
  const widths = () =>
    page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      screen: document.documentElement.clientWidth,
    }));
  // Hidden labels inside the columns once stretched the page to 700px on a 375px phone.
  const closed = await widths();
  expect(closed.page).toBeLessThanOrEqual(closed.screen);
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(page.getByRole('heading', { name: 'Assistant' })).toBeVisible();
  const open = await widths();
  expect(open.page).toBeLessThanOrEqual(open.screen);
});

test('on a wide screen the assistant sits beside the toolbar, not over it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open a sample retro' }).click();
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(page.getByRole('heading', { name: 'Assistant' })).toBeVisible();
  // Share is the last toolbar button; it must end before the panel starts.
  const share = await page.getByRole('button', { name: /Share/ }).first().boundingBox();
  const panel = await page.locator('.assistant').boundingBox();
  expect(share!.x + share!.width).toBeLessThan(panel!.x);
});
