import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { messages, reports, users } from '../db/schema.js';
import { createHarness, member, staffMember, type Harness } from '../test/harness.js';
import { runPeriodicJobs } from './index.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

async function later(days: number) {
  const saved = h.now.value;
  h.now.value = new Date(saved.getTime() + days * 24 * 3600 * 1000);
  try {
    await runPeriodicJobs(h.deps);
  } finally {
    h.now.value = saved;
  }
}

describe('legal hold', () => {
  it('can be set only by senior moderators', async () => {
    const a = await member(h);
    const b = await member(h);
    await a.request('POST', '/v1/reports', {
      subjectId: b.userId,
      category: 'non_consensual_intimate_image',
    });
    const [report] = await h.deps.db.select().from(reports).where(eq(reports.reporterId, a.userId));
    const mod = await staffMember(h, ['moderator']);
    expect(
      (
        await mod.request('POST', `/staff/v1/reports/${report?.id}/legal-hold`, {
          hold: true,
          reason: 'test',
        })
      ).statusCode,
    ).toBe(403);
    const senior = await staffMember(h, ['senior_moderator']);
    expect(
      (
        await senior.request('POST', `/staff/v1/reports/${report?.id}/legal-hold`, {
          hold: true,
          reason: 'preservation request',
        })
      ).statusCode,
    ).toBe(200);
  });

  it('preserves evidence, conversation content and the reported account past normal retention', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
      .conversationId as string;
    const msg = (
      await b.request('POST', `/v1/conversations/${id}/messages`, { body: 'preserve me' })
    ).json();
    await a.request('POST', '/v1/reports', {
      subjectId: b.userId,
      category: 'coercion_or_exploitation',
      messageIds: [msg.id],
    });
    const [report] = await h.deps.db.select().from(reports).where(eq(reports.reporterId, a.userId));
    const senior = await staffMember(h, ['senior_moderator']);
    await senior.request('POST', `/staff/v1/reports/${report?.id}/assign`);
    await senior.request('POST', `/staff/v1/reports/${report?.id}/close`, { outcome: 'actioned' });
    await senior.request('POST', `/staff/v1/reports/${report?.id}/legal-hold`, {
      hold: true,
      reason: 'police preservation request',
    });
    await a.request('POST', `/v1/conversations/${id}/leave`);
    await b.request('POST', '/v1/account/delete', { password: 'correct horse battery staple' });

    await later(400);
    const [kept] = await h.deps.db
      .select()
      .from(reports)
      .where(eq(reports.id, report?.id as string));
    expect(kept?.evidence.messages).toHaveLength(1);
    expect(
      await h.deps.db.select().from(messages).where(eq(messages.conversationId, id)),
    ).toHaveLength(1);
    expect(await h.deps.db.select().from(users).where(eq(users.id, b.userId))).toHaveLength(1);

    await senior.request('POST', `/staff/v1/reports/${report?.id}/legal-hold`, {
      hold: false,
      reason: 'released',
    });
    await later(400);
    expect(await h.deps.db.select().from(users).where(eq(users.id, b.userId))).toHaveLength(0);
  });
});
