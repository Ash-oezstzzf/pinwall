#!/usr/bin/env node
// Captures the README screenshot of the assistant (demo model) from the production build.
//   npx ng build && node scripts/screenshot-assistant.mjs
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const port = 4332;
const server = spawn(process.execPath, ['scripts/serve-dist.mjs', 'dist/pinwall/browser', String(port)], {
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
try {
  const context = await browser.newContext({
    colorScheme: 'light',
    viewport: { width: 1280, height: 800 },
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
  await page.getByRole('button', { name: 'Assistant' }).click();
  await page.getByRole('button', { name: 'Group similar notes' }).click();
  await page.getByRole('button', { name: 'Colour and gather' }).waitFor();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: 'docs/assistant.png' });
  console.log('Saved docs/assistant.png');
} finally {
  await browser.close();
  server.kill();
}
