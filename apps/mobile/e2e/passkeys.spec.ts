import { expect, test } from '@playwright/test';

test('a member adds a passkey and signs in with it', async ({ page, context }) => {
  // Chromium's virtual authenticator stands in for a phone or security key.
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
    },
  });

  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('alex@example.test');
  await page.getByLabel('Password').fill('noodl development password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/discover');

  await page.goto('/settings/sessions');
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page.getByText('Passkey added.')).toBeVisible();

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Sign out everywhere' }).click();
  await page.waitForURL('**/welcome');

  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await page.waitForURL('**/discover');
});
