import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the production build (so the CSP and service-worker setup are real),
// with peer-to-peer sync switched off so tests never touch public relays. Build first: npx ng build
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4330',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      // Locally, use the installed Edge so no browser download is needed; CI installs Chromium.
      use: { ...devices['Desktop Chrome'], ...(process.env['CI'] ? {} : { channel: 'msedge' }) },
    },
  ],
  webServer: {
    command: 'node scripts/serve-dist.mjs dist/pinwall/browser 4330',
    url: 'http://127.0.0.1:4330',
    reuseExistingServer: !process.env['CI'],
  },
});
