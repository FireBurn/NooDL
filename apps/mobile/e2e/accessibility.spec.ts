import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Automated WCAG 2.2 A and AA checks on the main screens. Automated checks
 * find only part of the problems; screen reader passes on devices are still
 * needed (TODO.md).
 */
async function signIn(page: Page) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('morgan@example.test');
  await page.getByLabel('Password').fill('noodl development password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/discover');
}

async function check(page: Page, name: string) {
  await page.waitForTimeout(800);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious.map(
      (v) =>
        `${name}: ${v.id} (${v.nodes.length}) ${v.help} :: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`,
    ),
  ).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    test('signed-out screens', async ({ page }) => {
      for (const path of ['/welcome', '/sign-in', '/sign-up', '/forgot-password']) {
        await page.goto(path);
        await check(page, path);
      }
    });

    test('signed-in screens', async ({ page }) => {
      await signIn(page);
      for (const path of [
        '/discover',
        '/chats',
        '/me',
        '/settings/contact',
        '/settings/privacy',
        '/settings/health',
        '/settings/privacy-centre',
        '/settings/profile',
      ]) {
        await page.goto(path);
        await check(page, path);
      }
    });
  });
}
