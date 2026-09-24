import { expect, test, type Page } from '@playwright/test';

const API = 'http://localhost:4100';
const PASSWORD = 'noodl development password';

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('a new person signs up, confirms their email and reaches the private checks', async ({
  page,
  request,
}) => {
  const email = `e2e.${Date.now()}@example.test`;
  await page.goto('/sign-up');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('a long e2e passphrase');
  await page.getByLabel('Day').fill('5');
  await page.getByLabel('Month').fill('6');
  await page.getByLabel('Year').fill('1994');
  await page.getByRole('switch', { name: /I agree/ }).click();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your email', level: 2 })).toBeVisible();

  const outbox = await (
    await request.get(`${API}/dev/outbox?to=${encodeURIComponent(email)}`)
  ).json();
  const link = /(http\S+#token=[A-Za-z0-9_-]+)/.exec(outbox.messages[0].body)?.[1];
  expect(link).toBeTruthy();
  await page.goto(link!.replace('http://localhost:8181', ''));
  await expect(page.getByText('Email confirmed')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Nearly there', level: 2 })).toBeVisible();
  await expect(page.getByText('2. Live face check')).toBeVisible();
});

test('someone under 18 cannot create an account', async ({ page }) => {
  await page.goto('/sign-up');
  await page.getByLabel('Email').fill(`young.${Date.now()}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill('a long e2e passphrase');
  await page.getByLabel('Day').fill('1');
  await page.getByLabel('Month').fill('1');
  await page.getByLabel('Year').fill(String(new Date().getFullYear() - 16));
  await page.getByRole('switch', { name: /I agree/ }).click();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/only for adults/)).toBeVisible();
});

test('matched members can message each other', async ({ browser }) => {
  const robin = await browser.newPage();
  await signIn(robin, 'robin@example.test');
  await robin.waitForURL('**/discover');
  await robin.goto('/chats');
  await robin.getByRole('button', { name: /^Jo/ }).click();
  const text = `Hello from e2e ${Date.now()}`;
  await robin.getByLabel('Message Jo').fill(text);
  await robin.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(robin.getByLabel(/^You, /).getByText(text)).toBeVisible();

  const jo = await browser.newPage();
  await signIn(jo, 'jo@example.test');
  await jo.waitForURL('**/discover');
  await jo.goto('/chats');
  await jo.getByRole('button', { name: /^Robin/ }).click();
  await expect(jo.getByLabel(/^Robin, /).getByText(text)).toBeVisible();
});

test("discovery respects both people's preferences", async ({ page }) => {
  // Priya is interested in women and non-binary people; Dev is a man, so neither sees the other.
  await signIn(page, 'dev@example.test');
  await page.waitForURL('**/discover');
  await expect(page.getByRole('button', { name: /^Robin/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Priya/ })).toHaveCount(0);
});

test('blocking someone removes them from discovery straight away', async ({ page }) => {
  await signIn(page, 'dev@example.test');
  await page.waitForURL('**/discover');
  const card = page.getByRole('button', { name: /^Robin/ }).first();
  await expect(card).toBeVisible();
  await card.click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await page.waitForURL('**/discover');
  await expect(page.getByRole('button', { name: /^Robin/ })).toHaveCount(0);
});
