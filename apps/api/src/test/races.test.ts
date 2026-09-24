import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversations, encounterStages, messages } from '../db/schema.js';
import { orderedPair } from '../modules/relations.js';
import { createHarness, member, type Harness } from './harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

describe('races', () => {
  it('two people liking each other at the same moment get exactly one conversation', async () => {
    for (let i = 0; i < 5; i += 1) {
      const a = await member(h, { intents: ['dates'] });
      const b = await member(h, { intents: ['dates'] });
      const [ra, rb] = await Promise.all([
        a.request('POST', '/v1/likes', { userId: b.userId }),
        b.request('POST', '/v1/likes', { userId: a.userId }),
      ]);
      expect([ra.statusCode, rb.statusCode]).toEqual([200, 200]);
      const [userA, userB] = orderedPair(a.userId, b.userId);
      const open = await h.deps.db
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.userA, userA),
            eq(conversations.userB, userB),
            isNull(conversations.closedAt),
          ),
        );
      expect(open).toHaveLength(1);
      expect([ra.json().matched, rb.json().matched]).toContain(true);
    }
  });

  it('simultaneous stage confirmations create one stage record and open feedback', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
      .conversationId as string;
    await Promise.all([
      a.request('POST', `/v1/conversations/${id}/stages/met/confirm`),
      b.request('POST', `/v1/conversations/${id}/stages/met/confirm`),
    ]);
    const rows = await h.deps.db
      .select()
      .from(encounterStages)
      .where(eq(encounterStages.conversationId, id));
    expect(rows).toHaveLength(1);
    const stages = (await a.request('GET', `/v1/conversations/${id}/stages`)).json().stages;
    expect(stages.find((s: { stage: string }) => s.stage === 'met').feedbackOpen).toBe(true);
  });

  it('no message is stored after a conversation is closed, however the requests interleave', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
      .conversationId as string;
    const sends = Array.from({ length: 10 }, (_, i) =>
      a.request('POST', `/v1/conversations/${id}/messages`, { body: `m${i}` }),
    );
    const leave = b.request('POST', `/v1/conversations/${id}/leave`);
    const results = await Promise.all([...sends, leave]);
    for (const r of results.slice(0, 10)) expect([201, 410]).toContain(r.statusCode);
    const [convo] = await h.deps.db.select().from(conversations).where(eq(conversations.id, id));
    expect(convo?.closedAt).not.toBeNull();
    // After closure, nothing further is accepted.
    expect(
      (await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'late' })).statusCode,
    ).toBe(410);
    const stored = await h.deps.db.select().from(messages).where(eq(messages.conversationId, id));
    expect(stored.some((m) => m.body === 'late')).toBe(false);
  });

  it('a consent withdrawal and an intimate upload never leave consent granted', async () => {
    const a = await member(h, { intents: ['hookups'], platform: 'web' });
    const b = await member(h, { intents: ['hookups'], platform: 'web' });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
      .conversationId as string;
    await b.request('PUT', '/v1/preferences/contact', { images: 'including_intimate' });
    await b.request('PUT', `/v1/conversations/${id}/intimate-consent`, { granted: true });
    await Promise.all([
      b.request('PUT', `/v1/conversations/${id}/intimate-consent`, { granted: false }),
      a.request('PUT', `/v1/conversations/${id}/intimate-consent`, { granted: true }),
    ]);
    const list = (await b.request('GET', '/v1/conversations')).json().conversations;
    expect(list.find((c: { id: string }) => c.id === id).intimateConsent).toBe(false);
  });
});
