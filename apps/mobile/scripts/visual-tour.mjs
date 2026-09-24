// Signs in as a fictitious seed member and screenshots the main screens in
// light and dark mode, for visual review. Needs the API (seeded) and
// `serve-web.mjs` running. Usage: node scripts/visual-tour.mjs <outdir>
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'screenshots';
const base = process.env.WEB_URL ?? 'http://localhost:8081';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    colorScheme: scheme,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => process.stdout.write(`pageerror: ${e.message}\n`));
  const shot = async (name) => {
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${scheme}-${name}.png`, fullPage: true });
  };
  await page.goto(`${base}/welcome`);
  await shot('01-welcome');
  await page.goto(`${base}/sign-up`);
  await shot('02-sign-up');
  await page.goto(`${base}/sign-in`);
  await page.getByLabel('Email').fill('robin@example.test');
  await page.getByLabel('Password').fill('noodl development password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/discover');
  await shot('03-discover');
  await page.getByRole('button', { name: /^Nia/ }).first().click();
  await page.waitForURL('**/person/**');
  await shot('04-person');
  await page.goto(`${base}/chats`);
  await shot('05-chats');
  await page.getByRole('button', { name: /^Jo/ }).first().click();
  await page.waitForURL('**/chat/**');
  await shot('06-chat');
  await page.goto(`${base}/me`);
  await shot('07-me');
  await page.goto(`${base}/settings/contact`);
  await shot('08-contact');
  await page.goto(`${base}/settings/profile`);
  await shot('09-profile');
  await page.goto(`${base}/settings/health`);
  await shot('10-health');
  await page.goto(`${base}/report/00000000-0000-4000-8000-000000000000?name=Example`);
  await shot('11-report');
  await context.close();
}
await browser.close();
