import { defineConfig } from '@playwright/test';

// End-to-end tests against a seeded API (port 4100) and the exported web app
// (port 8181). Run with `npm run e2e -w @noodl/mobile`.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://localhost:8181',
    viewport: { width: 412, height: 915 },
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'e2e/start-api.sh',
      url: 'http://localhost:4100/health',
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: 'node scripts/serve-web.mjs dist-e2e 8181',
      url: 'http://localhost:8181',
      reuseExistingServer: false,
    },
  ],
});
