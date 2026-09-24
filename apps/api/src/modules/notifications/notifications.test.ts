import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { devNotifications } from '../../db/schema.js';
import { runPeriodicJobs } from '../../jobs/index.js';
import { createHarness, member, upload, type Client, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

async function withToken(c: Client) {
  expect(
    (await c.request('PUT', '/v1/notifications/token', { token: `ExponentPushToken[${c.userId}]` }))
      .statusCode,
  ).toBe(204);
  return c;
}
const sent = (userId: string) =>
  h.deps.db.select().from(devNotifications).where(eq(devNotifications.userId, userId));

async function pair() {
  const a = await withToken(await member(h, { intents: ['dates', 'hookups'], nickname: 'Alpha' }));
  const b = await withToken(await member(h, { intents: ['dates', 'hookups'], nickname: 'Bravo' }));
  await a.request('POST', '/v1/likes', { userId: b.userId });
  const res = await b.request('POST', '/v1/likes', { userId: a.userId });
  return { a, b, id: res.json().conversationId as string };
}

describe('notifications', () => {
  it('use generic wording with no names or message text', async () => {
    const { a, b, id } = await pair();
    await a.request('POST', `/v1/conversations/${id}/messages`, {
      body: 'Private words for Bravo',
    });
    const rows = await sent(b.userId);
    expect(rows.length).toBeGreaterThan(0);
    const text = JSON.stringify(rows);
    expect(text).not.toContain('Private words');
    expect(text).not.toContain('Alpha');
    expect(rows.at(-1)?.body).toBe('You have a new message');
  });

  it('are not sent for held images, so nothing is revealed before consent', async () => {
    h.classifier.verdict = 'unknown';
    const { a, b, id } = await pair();
    const before = (await sent(b.userId)).length;
    const img = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .jpeg()
      .toBuffer();
    await upload(h, a, `/v1/conversations/${id}/images`, img);
    expect((await sent(b.userId)).length).toBe(before);
    h.classifier.verdict = 'safe';
  });

  it('respect mute and the off setting', async () => {
    const { a, b, id } = await pair();
    await b.request('PUT', `/v1/conversations/${id}/mute`, { muted: true });
    const before = (await sent(b.userId)).length;
    await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'hi' });
    expect((await sent(b.userId)).length).toBe(before);
    await a.request('PUT', '/v1/preferences/contact', { notifications: 'off' });
    const beforeOff = (await sent(a.userId)).length;
    await b.request('POST', `/v1/conversations/${id}/messages`, { body: 'hello' });
    expect((await sent(a.userId)).length).toBe(beforeOff);
  });

  it('stop when the device signs out', async () => {
    const { a, b, id } = await pair();
    await b.request('POST', '/v1/auth/logout');
    const before = (await sent(b.userId)).length;
    await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'hi' });
    expect((await sent(b.userId)).length).toBe(before);
  });

  it('send health reminders with the person’s own discreet label and nothing else', async () => {
    const a = await withToken(await member(h));
    await a.request('PUT', '/v1/health/reminder', {
      enabled: true,
      intervalDays: 30,
      nextDueOn: '2026-09-25',
    });
    const saved = h.now.value;
    h.now.value = new Date('2026-09-25T09:00:00Z');
    try {
      await runPeriodicJobs(h.deps);
    } finally {
      h.now.value = saved;
    }
    const rows = await sent(a.userId);
    expect(rows.at(-1)?.body).toBe('Personal reminder');
    expect(JSON.stringify(rows)).not.toMatch(/sti|test|health|clinic/i);
    expect((await a.request('GET', '/v1/health/reminder')).json().reminder.nextDueOn).toBe(
      '2026-10-25',
    );
  });
});
