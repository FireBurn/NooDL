import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { messages, reports } from '../db/schema.js';
import { createHarness, member, upload, type Harness } from '../test/harness.js';
import { runPeriodicJobs } from './index.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

async function later(days: number, fn: () => Promise<unknown>) {
  const saved = h.now.value;
  h.now.value = new Date(saved.getTime() + days * 24 * 3600 * 1000);
  try {
    await fn();
  } finally {
    h.now.value = saved;
  }
}

describe('message retention', () => {
  it('deletes content of conversations closed more than 90 days ago, keeping report copies', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
      .conversationId as string;
    const msg = (
      await a.request('POST', `/v1/conversations/${id}/messages`, {
        body: 'kept only in the report',
      })
    ).json();
    const img = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .jpeg()
      .toBuffer();
    await upload(h, a, `/v1/conversations/${id}/images`, img);
    await b.request('POST', '/v1/reports', {
      subjectId: a.userId,
      category: 'harassment',
      messageIds: [msg.id],
    });
    await b.request('POST', `/v1/conversations/${id}/leave`);

    await later(30, () => runPeriodicJobs(h.deps));
    expect(
      await h.deps.db.select().from(messages).where(eq(messages.conversationId, id)),
    ).not.toHaveLength(0);

    const files = h.storage.objects.size;
    await later(91, () => runPeriodicJobs(h.deps));
    expect(
      await h.deps.db.select().from(messages).where(eq(messages.conversationId, id)),
    ).toHaveLength(0);
    expect(h.storage.objects.size).toBeLessThan(files);
    const [report] = await h.deps.db.select().from(reports).where(eq(reports.reporterId, b.userId));
    expect(report?.evidence.messages[0]?.body).toBe('kept only in the report');
  });

  it('keeps content of open conversations', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
      .conversationId as string;
    await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'still here' });
    await later(400, () => runPeriodicJobs(h.deps));
    expect(
      await h.deps.db.select().from(messages).where(eq(messages.conversationId, id)),
    ).toHaveLength(1);
  });
});
