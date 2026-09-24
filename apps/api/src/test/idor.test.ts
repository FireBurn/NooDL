import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatRequests, sessions } from '../db/schema.js';
import { createHarness, member, upload, type Client, type Harness } from './harness.js';

/**
 * Broken object-level authorisation sweep. An outsider (a normal, active
 * member with no relationship to A and B) tries every route that takes an ID
 * belonging to someone else. Every attempt must be refused, and nothing
 * belonging to A or B may appear in any response body.
 */
let h: Harness;
let a: Client;
let b: Client;
let outsider: Client;
const ids: Record<string, string> = {};

beforeAll(async () => {
  h = await createHarness();
  a = await member(h, { intents: ['dates'], nickname: 'OwnerA' });
  b = await member(h, { intents: ['dates'], nickname: 'OwnerB' });
  outsider = await member(h, { intents: ['friends'] });
  await a.request('POST', '/v1/likes', { userId: b.userId });
  ids.conversation = (
    await b.request('POST', '/v1/likes', { userId: a.userId })
  ).json().conversationId;
  const img = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
    .jpeg()
    .toBuffer();
  ids.messageImage = (
    await upload(h, a, `/v1/conversations/${ids.conversation}/images`, img)
  ).json().mediaId;
  ids.message = (
    await a.request('POST', `/v1/conversations/${ids.conversation}/messages`, {
      body: 'PRIVATE-A-TO-B',
    })
  ).json().id;
  ids.photo = (await upload(h, a, '/v1/photos', img, { visibility: 'matches' })).json().id;
  ids.facePhoto = (await upload(h, a, '/v1/request-photos', img)).json().id;
  const c = await member(h, { intents: ['dates'] });
  await c.request('PUT', '/v1/preferences/contact', { firstContact: 'anyone_eligible' });
  await a.request('POST', '/v1/chat-requests', {
    recipientId: c.userId,
    message: 'hi',
    facePhotoId: ids.facePhoto,
  });
  const [req] = await h.deps.db
    .select()
    .from(chatRequests)
    .where(eq(chatRequests.senderId, a.userId));
  ids.request = req?.id as string;
  const [sess] = await h.deps.db.select().from(sessions).where(eq(sessions.userId, a.userId));
  ids.session = sess?.id as string;
});
afterAll(async () => {
  await h.close();
});

describe('object-level authorisation', () => {
  const cases: [string, string, () => string, unknown?][] = [
    ['GET', 'messages', () => `/v1/conversations/${ids.conversation}/messages`],
    ['POST', 'send message', () => `/v1/conversations/${ids.conversation}/messages`, { body: 'x' }],
    [
      'PUT',
      'intimate consent',
      () => `/v1/conversations/${ids.conversation}/intimate-consent`,
      { granted: false },
    ],
    ['POST', 'mark read', () => `/v1/conversations/${ids.conversation}/read`],
    ['PUT', 'mute', () => `/v1/conversations/${ids.conversation}/mute`, { muted: true }],
    ['POST', 'leave', () => `/v1/conversations/${ids.conversation}/leave`],
    ['DELETE', 'delete conversation', () => `/v1/conversations/${ids.conversation}`],
    ['GET', 'stages', () => `/v1/conversations/${ids.conversation}/stages`],
    ['POST', 'confirm stage', () => `/v1/conversations/${ids.conversation}/stages/met/confirm`],
    [
      'POST',
      'give feedback',
      () => `/v1/conversations/${ids.conversation}/stages/chatted/feedback`,
      { respectfulCommunication: 'no' },
    ],
    ['GET', 'message image url', () => `/v1/media/${ids.messageImage}/url`],
    ['GET', 'matches-only photo url', () => `/v1/media/${ids.photo}/url`],
    ['GET', 'request face photo url', () => `/v1/media/${ids.facePhoto}/url`],
    ['PATCH', 'edit photo', () => `/v1/photos/${ids.photo}`, { visibility: 'public' }],
    ['DELETE', 'delete photo', () => `/v1/photos/${ids.photo}`],
    ['POST', 'accept request', () => `/v1/chat-requests/${ids.request}/accept`],
    ['POST', 'decline request', () => `/v1/chat-requests/${ids.request}/decline`],
    ['DELETE', 'withdraw request', () => `/v1/chat-requests/${ids.request}`],
    ['DELETE', 'revoke session', () => `/v1/auth/sessions/${ids.session}`],
  ];

  for (const [method, name, path, body] of cases) {
    it(`refuses an outsider: ${name}`, async () => {
      const res = await outsider.request(method, path(), body);
      expect([403, 404, 410]).toContain(res.statusCode);
      expect(res.body).not.toContain('PRIVATE-A-TO-B');
      expect(res.body).not.toContain('OwnerA');
    });
  }

  it('left everything intact for the real members', async () => {
    const msgs = (await b.request('GET', `/v1/conversations/${ids.conversation}/messages`)).json()
      .messages;
    expect(msgs.some((m: { body?: string }) => m.body === 'PRIVATE-A-TO-B')).toBe(true);
    expect((await b.request('GET', `/v1/media/${ids.photo}/url`)).statusCode).toBe(200);
    const convo = (await b.request('GET', '/v1/conversations'))
      .json()
      .conversations.find((c: { id: string }) => c.id === ids.conversation);
    expect(convo.open).toBe(true);
    expect(convo.muted).toBe(false);
    expect((await a.request('GET', '/v1/auth/sessions')).json().sessions.length).toBeGreaterThan(0);
  });

  it('does not let a member of one conversation attach messages from it to a report about a stranger', async () => {
    const res = await outsider.request('POST', '/v1/reports', {
      subjectId: a.userId,
      category: 'other',
      messageIds: [ids.message],
    });
    expect(res.statusCode).toBe(202);
    const { reports } = await import('../db/schema.js');
    const [row] = await h.deps.db
      .select()
      .from(reports)
      .where(eq(reports.reporterId, outsider.userId));
    expect(row?.evidence.messages).toHaveLength(0);
  });
});
