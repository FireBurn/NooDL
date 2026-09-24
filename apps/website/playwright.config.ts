import { defineConfig } from '@playwright/test';

// Accessibility checks for the public website. Run with `npm run check:a11y -w @noodl/website`.
export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:4321' },
  webServer: {
    command: 'node scripts/serve.mjs 4321',
    url: 'http://localhost:4321',
    reuseExistingServer: !process.env.CI,
  },
});
