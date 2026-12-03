#!/usr/bin/env node
// Captures the README screenshots from the production build: a sample board in both themes.
//   npx ng build && node scripts/screenshots.mjs [--webp=path/to/card.webp]
// The optional WebP (for a portfolio card) is encoded by the browser itself, so no image library is needed.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const webpArg = process.argv.find((a) => a.startsWith('--webp='))?.slice(7);
const port = 4331;
const server = spawn(
  process.execPath,
  ['scripts/serve-dist.mjs', 'dist/pinwall/browser', String(port)],
  {
    stdio: 'ignore',
  },
);
await new Promise((r) => setTimeout(r, 800));
mkdirSync('docs', { recursive: true });

const browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
try {
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({
      colorScheme: theme,
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
    });
    await context.addInitScript(() => {
      localStorage.setItem('pinwall:p2p', 'off');
      localStorage.setItem(
        'pinwall:profile',
        JSON.stringify({ id: 'screenshot', name: 'Calm Otter', color: '#1864ab' }),
      );
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.getByRole('button', { name: 'Open a sample retro' }).click();
    await page.locator('app-note-card').nth(6).waitFor();
    // A couple of votes so the board looks used.
    for (const i of [0, 3, 5]) await page.locator('app-note-card .vote').nth(i).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    const file = `docs/board-${theme}.png`;
    await page.screenshot({ path: file });
    console.log('saved', file);

    if (webpArg && theme === 'light') {
      const png = readFileSync(file).toString('base64');
      // Encode on a blank page: the app's CSP (rightly) does not allow data: images.
      const blank = await context.newPage();
      const webp = await blank.evaluate(async (data) => {
        const img = new Image();
        img.src = `data:image/png;base64,${data}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 960;
        canvas.height = 600;
        canvas.getContext('2d').drawImage(img, 0, 0, 960, 600);
        return canvas.toDataURL('image/webp', 0.82).split(',')[1];
      }, png);
      writeFileSync(webpArg, Buffer.from(webp, 'base64'));
      console.log('saved', webpArg);
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}
