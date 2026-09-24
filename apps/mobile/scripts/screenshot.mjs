import { chromium } from '@playwright/test';
const [, , url, out, scheme = 'light'] = process.argv;
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 412, height: 915 },
  colorScheme: scheme,
  deviceScaleFactor: 1,
});
page.on('console', (m) => {
  if (m.type() === 'error') console.log('console:', m.text());
});
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
