// Screenshots the staff console for visual review, signed in as the seeded
// development moderator. Needs STAFF_TOTP_SECRET (printed by `npm run seed`).
// Usage: STAFF_TOTP_SECRET=... node scripts/visual-tour.mjs <outdir>
import { chromium } from '@playwright/test';
import * as OTPAuth from 'otpauth';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'screenshots';
const secret = process.env.STAFF_TOTP_SECRET;
if (!secret) throw new Error('Set STAFF_TOTP_SECRET');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
page.on('pageerror', (e) => process.stdout.write(`pageerror: ${e.message}\n`));
await page.goto(process.env.ADMIN_URL ?? 'http://localhost:5173');
await page.screenshot({ path: `${out}/01-login.png` });
await page.getByLabel('Email').fill('moderator@noodl.test');
await page.getByLabel('Password').fill('noodl development password');
const code = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate();
await page.getByLabel(/Six-digit code/).fill(code);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.getByRole('heading', { name: 'Reports' }).waitFor();
await page.screenshot({ path: `${out}/02-reports.png` });
await page.getByRole('button', { name: 'Open', exact: true }).first().click();
await page.waitForTimeout(1000);
const assign = page.getByRole('button', { name: 'Assign to me' });
if (await assign.count()) await assign.first().click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/03-report.png`, fullPage: true });
await page.getByRole('button', { name: 'Audit log' }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/04-audit.png` });
await browser.close();
