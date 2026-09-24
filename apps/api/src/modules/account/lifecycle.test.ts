import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { messages, reports, users } from '../../db/schema.js';
import { runPeriodicJobs } from '../../jobs/index.js';
import {
  createHarness,
  makeRequester,
  member,
  staffMember,
  upload,
  type Harness,
} from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

const password = 'correct horse battery staple';

async function pair() {
  const a = await member(h, { intents: ['dates'] });
  const b = await member(h, { intents: ['dates'] });
  await a.request('POST', '/v1/likes', { userId: b.userId });
  const res = await b.request('POST', '/v1/likes', { userId: a.userId });
  return { a, b, conversationId: res.json().conversationId as string };
}

describe('account deletion', () => {
  it('requires the password', async () => {
    const a = await member(h);
    expect(
      (await a.request('POST', '/v1/account/delete', { password: 'wrong one' })).statusCode,
    ).toBe(400);
  });

  it('closes the account at once: signed out, hidden, conversations ended', async () => {
    const { a, b, conversationId } = await pair();
    expect((await a.request('POST', '/v1/account/delete', { password })).statusCode).toBe(200);
    expect((await a.request('GET', '/v1/me')).statusCode).toBe(401);
    expect((await b.request('GET', `/v1/profiles/${a.userId}`)).statusCode).toBe(404);
    expect(
      (await b.request('POST', `/v1/conversations/${conversationId}/messages`, { body: 'hi' }))
        .statusCode,
    ).toBe(410);
    const login = await makeRequester(h)('POST', '/v1/auth/login', {
      email: (await h.deps.db.select().from(users).where(eq(users.id, a.userId)))[0]?.email,
      password,
    });
    expect(login.statusCode).toBe(400);
  });

  it('erases the account and its files after the delay, keeping report evidence about them', async () => {
    const { a, b, conversationId } = await pair();
    const img = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .jpeg()
      .toBuffer();
    await upload(h, a, '/v1/photos', img, { visibility: 'public' });
    const msg = await a.request('POST', `/v1/conversations/${conversationId}/messages`, {
      body: 'harassing text',
    });
    await b.request('POST', '/v1/reports', {
      subjectId: a.userId,
      category: 'harassment',
      messageIds: [msg.json().id],
    });
    const filesBefore = h.storage.objects.size;
    await a.request('POST', '/v1/account/delete', { password });

    await runPeriodicJobs(h.deps);
    expect(await h.deps.db.select().from(users).where(eq(users.id, a.userId))).toHaveLength(1);

    const saved = h.now.value;
    h.now.value = new Date(saved.getTime() + 8 * 24 * 3600 * 1000);
    try {
      await runPeriodicJobs(h.deps);
    } finally {
      h.now.value = saved;
    }
    expect(await h.deps.db.select().from(users).where(eq(users.id, a.userId))).toHaveLength(0);
    expect(
      await h.deps.db.select().from(messages).where(eq(messages.senderId, a.userId)),
    ).toHaveLength(0);
    expect(h.storage.objects.size).toBeLessThan(filesBefore);
    const [report] = await h.deps.db.select().from(reports).where(eq(reports.reporterId, b.userId));
    expect(report?.subjectId).toBeNull();
    expect(report?.evidence.messages[0]?.body).toBe('harassing text');
  });
});

describe('data export', () => {
  it('contains the person’s own data and names others only by nickname', async () => {
    const a = await member(h, { nickname: 'Exporter', intents: ['dates'] });
    const b = await member(h, { nickname: 'Other', intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const match = await b.request('POST', '/v1/likes', { userId: a.userId });
    await b.request('POST', `/v1/conversations/${match.json().conversationId}/messages`, {
      body: 'hello Exporter',
    });
    const res = await a.request('GET', '/v1/account/export');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment');
    const doc = res.json();
    expect(doc.profile.nickname).toBe('Exporter');
    expect(doc.conversations[0].with).toBe('Other');
    expect(doc.conversations[0].messages[0].text).toBe('hello Exporter');
    expect(res.body).not.toContain(b.userId);
    expect(res.body).not.toContain(b.email);
  });

  it('leaves out images withheld from the person', async () => {
    h.classifier.verdict = 'unknown';
    const { a, b, conversationId } = await pair();
    const img = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .jpeg()
      .toBuffer();
    await upload(h, a, `/v1/conversations/${conversationId}/images`, img);
    const doc = (await b.request('GET', '/v1/account/export')).json();
    expect(doc.conversations[0].messages).toHaveLength(0);
    h.classifier.verdict = 'safe';
  });
});

describe('repeat offenders', () => {
  it('stops a permanently banned email from registering again after erasure', async () => {
    const a = await member(h);
    const senior = await staffMember(h, ['senior_moderator']);
    const ban = await senior.request('POST', '/staff/v1/sanctions', {
      subjectId: a.userId,
      kind: 'permanent_ban',
      reasonCode: 'exploitation',
      notice: 'Your account has been closed for serious harm.',
    });
    expect(ban.statusCode).toBe(201);
    await h.deps.db
      .update(users)
      .set({ status: 'deleted', deletionRequestedAt: new Date(0) })
      .where(eq(users.id, a.userId));
    await runPeriodicJobs(h.deps);
    const anon = makeRequester(h);
    const again = await anon('POST', '/v1/auth/register', {
      email: a.email,
      password,
      dateOfBirth: '1990-01-01',
      country: 'GB',
      acceptedTerms: true,
    });
    expect(again.statusCode).toBe(202);
    expect(await h.deps.db.select().from(users).where(eq(users.email, a.email))).toHaveLength(0);
  });
});
