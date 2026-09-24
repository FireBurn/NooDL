import { expect, test } from '@playwright/test';

test('the app stays usable on a slow connection', async ({ page, context }) => {
  // Roughly a poor 3G connection: 400 kbps, 400 ms latency.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: 50_000,
    uploadThroughput: 50_000,
  });
  const started = Date.now();
  await page.goto('/sign-in', { timeout: 60_000 });
  await page.getByLabel('Email').fill('charlie@example.test');
  await page.getByLabel('Password').fill('noodl development password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/discover', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^Robin|^Jo|^Morgan|^Ash/ }).first()).toBeVisible({
    timeout: 30_000,
  });
  test
    .info()
    .annotations.push({
      type: 'duration',
      description: `${Date.now() - started} ms from first request to people shown`,
    });
});

test('losing the connection shows the offline state, not a crash', async ({ page, context }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('charlie@example.test');
  await page.getByLabel('Password').fill('noodl development password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/discover');
  await context.setOffline(true);
  // Chats has not been loaded yet, so it must fetch, fail and say so.
  await page.getByText('Chats', { exact: true }).last().click();
  await expect(page.getByText('You seem to be offline')).toBeVisible({ timeout: 20_000 });
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Conversations')).toBeVisible({ timeout: 20_000 });
});
