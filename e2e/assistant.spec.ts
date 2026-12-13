import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// The assistant runs on the demo model here (the default), so tests are fast and need no AI.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('pinwall:p2p', 'off'));
});

const column = (page: Page, name: string) =>
  page.locator('app-board-column').filter({ has: page.getByRole('heading', { name }) });

/** The colour of the note with this text (note text lives in a textarea, which has no text node). */
function colourOf(page: Page, text: string): Promise<string | undefined> {
  return page.evaluate((t) => {
    const area = [...document.querySelectorAll('textarea')].find((el) => el.value === t);
    return area?.closest('.note')?.className.match(/note-(\w+)/)?.[1];
  }, text);
}

async function openSampleWithAssistant(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open a sample retro' }).click();
  await expect(column(page, 'Went well').locator('app-note-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(page.getByRole('heading', { name: 'Assistant', level: 2 })).toBeFocused();
  await expect(page.getByText('Demo model (rules, no AI)')).toBeVisible();
}

test('groups similar notes, applies the colours as one undo step', async ({ page }) => {
  await openSampleWithAssistant(page);
  await page.getByRole('button', { name: 'Group similar notes' }).click();
  await expect(page.getByRole('heading', { name: /groups? found/ })).toBeVisible();
  const pairing = page.locator('.groups > li').filter({ hasText: 'Great pairing sessions' });
  await expect(pairing).toContainText('Pair on the flaky checkout test');

  const pairs = [
    'Great pairing sessions across time zones',
    'Pair on the flaky checkout test before Friday',
  ];
  const before = await Promise.all(pairs.map((t) => colourOf(page, t)));
  expect(before[0]).not.toBe(before[1]);
  await page.getByRole('button', { name: 'Colour and gather' }).click();
  await expect(page.locator('.toast')).toContainText(/Grouped \d+ notes into \d+ colours/);
  await expect.poll(() => colourOf(page, pairs[1])).toBe(await colourOf(page, pairs[0]));

  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect.poll(() => Promise.all(pairs.map((t) => colourOf(page, t)))).toEqual(before);
});

test('suggests action items and adds only the ticked ones', async ({ page }) => {
  await openSampleWithAssistant(page);
  const actions = column(page, 'Action items').locator('app-note-card');
  await expect(actions).toHaveCount(2);

  await page.getByRole('button', { name: 'Suggest actions' }).click();
  const picks = page.getByRole('group', { name: 'Suggested action items' }).getByRole('checkbox');
  await expect(picks).toHaveCount(2);
  await picks.first().uncheck();
  await page.getByRole('button', { name: 'Add to Action items' }).click();

  await expect(actions).toHaveCount(3);
  await expect(actions.first()).toContainText('(assistant)');
});

test('summarises the board', async ({ page }) => {
  await openSampleWithAssistant(page);
  await page.getByRole('button', { name: 'Summarise' }).click();
  await expect(page.getByRole('heading', { name: 'Summary', level: 3 })).toBeVisible();
  await expect(page.locator('.result')).toContainText('Shipped the new sign-up flow a week early');
});

test('routes free text, and refuses requests the assistant must not do', async ({ page }) => {
  await openSampleWithAssistant(page);
  const ask = page.getByLabel('Or ask in your own words');
  await ask.fill('Delete all the notes');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.locator('.result')).toContainText("I can't help with that here.");
  await expect(page.locator('app-note-card')).toHaveCount(7);

  await page.getByRole('button', { name: 'OK' }).click();
  await ask.fill('Can you give me a recap?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('Routed to: Summarising the board')).toBeVisible();
});

test('explains when the local model cannot be reached', async ({ page, context }) => {
  await context.addInitScript(() =>
    localStorage.setItem(
      'pinwall:ai',
      JSON.stringify({ mode: 'ollama', url: 'http://127.0.0.1:9', chatModel: 'qwen3:4b' }),
    ),
  );
  await page.goto('./');
  await page.getByRole('button', { name: 'Open a sample retro' }).click();
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(page.getByText('qwen3:4b via Ollama')).toBeVisible();
  await page.getByRole('button', { name: 'Summarise' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Could not reach Ollama at http://127.0.0.1:9',
  );
  await expect(page.getByRole('alert')).toContainText('OLLAMA_ORIGINS');

  // The call log shows what happened.
  await page.getByText(/Model calls \(1\)/).click();
  await expect(page.locator('.log td').first()).toHaveText('summarise');
});

test('switches between the demo and a local model in settings', async ({ page }) => {
  await openSampleWithAssistant(page);
  await page.getByRole('button', { name: 'Change model' }).click();
  await page.getByLabel(/My own model \(Ollama\)/).check();
  await expect(page.getByLabel('Ollama address')).toHaveValue('http://localhost:11434');
  await page.getByLabel('Model', { exact: true }).fill('llama3.2:3b');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('llama3.2:3b via Ollama')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(page.getByText('llama3.2:3b via Ollama')).toBeVisible();
});

/**
 * Stands in for WebLLM, which the app loads from /vendor only when the in-browser model is chosen:
 * reports download progress, then answers the summary request. No model is downloaded in tests.
 */
const FAKE_WEBLLM = `
export async function CreateWebWorkerMLCEngine(worker, modelId, options) {
  window.__webllmModel = modelId;
  options.initProgressCallback({ progress: 0.42, text: 'Fetching param cache[12/30]' });
  await new Promise((r) => setTimeout(r, 1500));
  options.initProgressCallback({ progress: 1, text: 'Ready' });
  return {
    interruptGenerate() {},
    chat: { completions: { async create(request) {
      window.__webllmRequests = (window.__webllmRequests || []).concat([request]);
      return {
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
          overview: 'A good sprint: the sign-up flow shipped early, but reviews are slow.',
          wentWell: ['Shipped the sign-up flow a week early'],
          toImprove: ['Reviews wait too long'],
        }) } }],
        usage: { prompt_tokens: 300, completion_tokens: 40 },
      };
    } } },
  };
}`;

async function fakeWebGpu(page: Page, available: boolean): Promise<void> {
  await page.addInitScript((ok) => {
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: ok ? { requestAdapter: async () => ({}) } : undefined,
    });
  }, available);
}

test('runs an open-source model in the browser, with download progress', async ({ page }) => {
  await fakeWebGpu(page, true);
  await page.route('**/vendor/web-llm/index.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: FAKE_WEBLLM }),
  );
  await page.route('**/vendor/webllm-worker.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'self.onmessage = () => {};' }),
  );
  await openSampleWithAssistant(page);
  await page.getByRole('button', { name: 'Change model' }).click();
  await page.getByLabel(/Open-source model in your browser/).check();
  await expect(page.getByText('This browser supports WebGPU.')).toBeVisible();
  await expect(page.getByLabel('Model', { exact: true })).toHaveValue('Qwen3-1.7B-q4f16_1-MLC');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Qwen3 1.7B in your browser')).toBeVisible();

  await page.getByRole('button', { name: 'Summarise' }).click();
  await expect(
    page.getByRole('progressbar', { name: 'Loading the in-browser model' }),
  ).toBeVisible();
  await expect(page.getByText('Downloading the model: 42%')).toBeVisible();
  await expect(page.getByText('A good sprint: the sign-up flow shipped early')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__webllmModel)).toBe('Qwen3-1.7B-q4f16_1-MLC');
  const request = await page.evaluate(() => (window as any).__webllmRequests[0]);
  expect(request.extra_body).toEqual({ enable_thinking: false });
  expect(request.response_format.type).toBe('json_object');
});

test('says plainly when the browser cannot run a model', async ({ page }) => {
  await fakeWebGpu(page, false);
  await openSampleWithAssistant(page);
  await page.getByRole('button', { name: 'Change model' }).click();
  await page.getByLabel(/Open-source model in your browser/).check();
  await expect(page.getByText("This browser can't run it:")).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`the assistant has no axe violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openSampleWithAssistant(page);
    await page.getByRole('button', { name: 'Suggest actions' }).click();
    await expect(page.getByRole('group', { name: 'Suggested action items' })).toBeVisible();
    const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
    const panel = await new AxeBuilder({ page })
      .include('app-assistant-panel')
      .withTags(tags)
      .analyze();
    expect(panel.violations).toEqual([]);

    await page.getByRole('button', { name: 'Change model' }).click();
    await page.getByLabel(/My own model \(Ollama\)/).check();
    const dialog = await new AxeBuilder({ page }).include('.ai-settings').withTags(tags).analyze();
    expect(dialog.violations).toEqual([]);

    await page.getByLabel(/Open-source model in your browser/).check();
    await expect(page.getByLabel('Model', { exact: true })).toBeVisible();
    const browser = await new AxeBuilder({ page }).include('.ai-settings').withTags(tags).analyze();
    expect(browser.violations).toEqual([]);
  });
}
