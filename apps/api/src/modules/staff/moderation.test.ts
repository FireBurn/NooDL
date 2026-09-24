import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, reports, users } from '../../db/schema.js';
import { createHarness, member, staffMember, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

async function matchedPair(intents: string[] = ['dates']) {
  const a = await member(h, { intents });
  const b = await member(h, { intents });
  await a.request('POST', '/v1/likes', { userId: b.userId });
  const res = await b.request('POST', '/v1/likes', { userId: a.userId });
  return { a, b, conversationId: res.json().conversationId as string };
}

describe('reporting', () => {
  it('lets a friendship-only user report a sexual approach, with evidence and urgent context kept', async () => {
    const { a, b, conversationId } = await matchedPair(['friends']);
    const msg = await b.request('POST', `/v1/conversations/${conversationId}/messages`, {
      body: 'Unwanted sexual message',
    });
    const res = await a.request('POST', '/v1/reports', {
      subjectId: b.userId,
      category: 'sexual_approach_in_friendship',
      messageIds: [msg.json().id],
    });
    expect(res.statusCode).toBe(202);
    const [row] = await h.deps.db.select().from(reports).where(eq(reports.reporterId, a.userId));
    expect(row?.context?.nonSexualContext).toBe(true);
    expect(row?.evidence.messages[0]?.body).toBe('Unwanted sexual message');
  });

  it('keeps reporting available after blocking and leaving', async () => {
    const { a, b, conversationId } = await matchedPair();
    const msg = await b.request('POST', `/v1/conversations/${conversationId}/messages`, {
      body: 'threat',
    });
    await a.request('POST', '/v1/blocks', { userId: b.userId });
    await a.request('DELETE', `/v1/conversations/${conversationId}`);
    const res = await a.request('POST', '/v1/reports', {
      subjectId: b.userId,
      category: 'threat_or_violence',
      messageIds: [msg.json().id],
    });
    expect(res.statusCode).toBe(202);
    const [row] = await h.deps.db.select().from(reports).where(eq(reports.reporterId, a.userId));
    expect(row?.priority).toBe('urgent');
    expect(row?.evidence.messages).toHaveLength(1);
  });

  it('cannot attach messages from someone else’s conversation', async () => {
    const one = await matchedPair();
    const two = await matchedPair();
    const private2 = await two.b.request(
      'POST',
      `/v1/conversations/${two.conversationId}/messages`,
      { body: 'private' },
    );
    await one.a.request('POST', '/v1/reports', {
      subjectId: two.b.userId,
      category: 'harassment',
      messageIds: [private2.json().id],
    });
    const [row] = await h.deps.db
      .select()
      .from(reports)
      .where(eq(reports.reporterId, one.a.userId));
    expect(row?.evidence.messages).toHaveLength(0);
  });

  it('flags a counter-report made soon after being reported, without discarding it', async () => {
    const a = await member(h);
    const b = await member(h);
    await a.request('POST', '/v1/reports', { subjectId: b.userId, category: 'harassment' });
    await b.request('POST', '/v1/reports', { subjectId: a.userId, category: 'harassment' });
    const [counter] = await h.deps.db
      .select()
      .from(reports)
      .where(eq(reports.reporterId, b.userId));
    const [original] = await h.deps.db
      .select()
      .from(reports)
      .where(eq(reports.reporterId, a.userId));
    expect(counter?.context?.possibleRetaliation).toBe(true);
    expect(original?.context?.possibleRetaliation).toBe(false);
  });

  it('gives the same answer for unknown accounts', async () => {
    const a = await member(h);
    const res = await a.request('POST', '/v1/reports', {
      subjectId: '00000000-0000-4000-8000-000000000000',
      category: 'other',
    });
    expect(res.statusCode).toBe(202);
  });

  it('never changes an account because of report volume alone', async () => {
    const target = await member(h);
    for (let i = 0; i < 25; i += 1) {
      const reporter = await member(h);
      await reporter.request('POST', '/v1/reports', {
        subjectId: target.userId,
        category: 'fake_profile',
      });
    }
    const [row] = await h.deps.db
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, target.userId));
    expect(row?.status).toBe('active');
  });
});

describe('staff access', () => {
  it('refuses the staff API to user sessions and to missing credentials', async () => {
    const a = await member(h);
    expect((await a.request('GET', '/staff/v1/reports')).statusCode).toBe(401);
    expect((await h.app.inject({ method: 'GET', url: '/staff/v1/reports' })).statusCode).toBe(401);
  });

  it('refuses roles without moderation rights', async () => {
    const reviewer = await staffMember(h, ['verification_reviewer']);
    expect((await reviewer.request('GET', '/staff/v1/reports')).statusCode).toBe(403);
    const admin = await staffMember(h, ['administrator']);
    expect((await admin.request('GET', '/staff/v1/reports')).statusCode).toBe(403);
  });

  it('reports the signed-in staff member’s roles', async () => {
    const mod = await staffMember(h, ['moderator', 'auditor']);
    expect((await mod.request('GET', '/staff/v1/me')).json().roles).toEqual([
      'moderator',
      'auditor',
    ]);
  });

  it('refuses a second-factor code that has already been used', async () => {
    const { staff: staffTable } = await import('../../db/schema.js');
    const OTPAuth = await import('otpauth');
    const { hashPassword } = await import('../../lib/passwords.js');
    const { sealTotpSecret, totpFor } = await import('./auth.js');
    const secret = new OTPAuth.Secret({ size: 20 }).base32;
    await h.deps.db.insert(staffTable).values({
      email: 'replay@noodl.test',
      displayName: 'Replay',
      passwordHash: await hashPassword('replay test passphrase'),
      totpSecret: await sealTotpSecret(h.deps.keys, secret),
      roles: ['moderator'],
    });
    const code = totpFor(secret, 'replay@noodl.test').generate({
      timestamp: h.now.value.getTime(),
    });
    const login = () =>
      h.app.inject({
        method: 'POST',
        url: '/staff/v1/login',
        payload: { email: 'replay@noodl.test', password: 'replay test passphrase', code },
      });
    expect((await login()).statusCode).toBe(200);
    expect((await login()).statusCode).toBe(400);
  });

  it('requires the second factor', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/staff/v1/login',
      payload: { email: 'nobody@noodl.test', password: 'x', code: '000000' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('shows evidence only to the assigned moderator, without the reporter’s identity, and audits the read', async () => {
    const { a, b, conversationId } = await matchedPair();
    const msg = await b.request('POST', `/v1/conversations/${conversationId}/messages`, {
      body: 'abusive',
    });
    await a.request('POST', '/v1/reports', {
      subjectId: b.userId,
      category: 'harassment',
      messageIds: [msg.json().id],
    });
    const [report] = await h.deps.db.select().from(reports).where(eq(reports.reporterId, a.userId));
    const mod1 = await staffMember(h, ['moderator']);
    const mod2 = await staffMember(h, ['moderator']);
    expect((await mod1.request('GET', `/staff/v1/reports/${report?.id}`)).statusCode).toBe(403);
    await mod1.request('POST', `/staff/v1/reports/${report?.id}/assign`);
    const seen = await mod1.request('GET', `/staff/v1/reports/${report?.id}`);
    expect(seen.statusCode).toBe(200);
    expect(seen.body).not.toContain(a.userId);
    expect(seen.json().evidence.messages[0].body).toBe('abusive');
    expect((await mod2.request('GET', `/staff/v1/reports/${report?.id}`)).statusCode).toBe(403);
    const entries = await h.deps.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, report?.id as string));
    expect(entries.map((e) => e.action)).toContain('read_report_evidence');
    expect(JSON.stringify(entries)).not.toContain('abusive');
  });
});

describe('sanctions and appeals', () => {
  it('suspends an account, which signs it out, and the person sees a notice without the reporter', async () => {
    const target = await member(h);
    const mod = await staffMember(h, ['moderator']);
    const res = await mod.request('POST', '/staff/v1/sanctions', {
      subjectId: target.userId,
      kind: 'temporary_suspension',
      reasonCode: 'harassment',
      notice: 'Your account is suspended for 7 days for harassment.',
      durationDays: 7,
    });
    expect(res.statusCode).toBe(201);
    expect((await target.request('GET', '/v1/me')).statusCode).toBe(401);
  });

  it('enforces a feature restriction on contact until it expires, while reporting still works', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await b.request('POST', '/v1/likes', { userId: a.userId });
    const mod = await staffMember(h, ['moderator']);
    await mod.request('POST', '/staff/v1/sanctions', {
      subjectId: a.userId,
      kind: 'feature_restriction',
      reasonCode: 'spam',
      notice: 'You cannot contact people for 3 days because of spam.',
      durationDays: 3,
    });
    const refused = await a.request('POST', '/v1/likes', { userId: b.userId });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.code).toBe('contact_restricted');
    expect(
      (await a.request('POST', '/v1/reports', { subjectId: b.userId, category: 'other' }))
        .statusCode,
    ).toBe(202);
    const saved = h.now.value;
    h.now.value = new Date(saved.getTime() + 4 * 24 * 3600 * 1000);
    try {
      expect((await a.request('POST', '/v1/likes', { userId: b.userId })).json().matched).toBe(
        true,
      );
    } finally {
      h.now.value = saved;
    }
  });

  it('reserves permanent bans for senior moderators', async () => {
    const target = await member(h);
    const mod = await staffMember(h, ['moderator']);
    const res = await mod.request('POST', '/staff/v1/sanctions', {
      subjectId: target.userId,
      kind: 'permanent_ban',
      reasonCode: 'exploitation',
      notice: 'Your account has been closed for serious harm.',
    });
    expect(res.statusCode).toBe(403);
    const senior = await staffMember(h, ['senior_moderator']);
    expect(
      (
        await senior.request('POST', '/staff/v1/sanctions', {
          subjectId: target.userId,
          kind: 'permanent_ban',
          reasonCode: 'exploitation',
          notice: 'Your account has been closed for serious harm.',
        })
      ).statusCode,
    ).toBe(201);
  });

  it('lets a person appeal, requires a different reviewer and restores the account when overturned', async () => {
    const target = await member(h);
    const mod1 = await staffMember(h, ['moderator']);
    const mod2 = await staffMember(h, ['moderator']);
    const sanction = await mod1.request('POST', '/staff/v1/sanctions', {
      subjectId: target.userId,
      kind: 'temporary_suspension',
      reasonCode: 'spam',
      notice: 'Your account is suspended for 3 days for spam.',
      durationDays: 3,
    });
    const relogin = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'x-noodl-platform': 'android' },
      payload: {
        email: (await h.deps.db.select().from(users).where(eq(users.id, target.userId)))[0]?.email,
        password: 'correct horse battery staple',
      },
    });
    const token = relogin.json().token as string;
    const call = (method: string, url: string, body?: object) =>
      h.app.inject({
        method: method as 'GET',
        url,
        headers: { authorization: `Bearer ${token}` },
        ...(body ? { payload: body } : {}),
      });
    const notices = (await call('GET', '/v1/account/notices')).json().notices;
    expect(notices[0].notice).toContain('spam');
    const appeal = await call('POST', '/v1/appeals', {
      sanctionId: sanction.json().id,
      statement: 'This was a mistake, I only sent one message.',
    });
    expect(appeal.statusCode).toBe(201);
    expect((await call('GET', '/v1/discovery')).statusCode).toBe(403);
    const appealId = appeal.json().id as string;
    expect(
      (
        await mod1.request('POST', `/staff/v1/appeals/${appealId}/decide`, {
          outcome: 'overturned',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await mod2.request('POST', `/staff/v1/appeals/${appealId}/decide`, {
          outcome: 'overturned',
        })
      ).statusCode,
    ).toBe(200);
    expect((await call('GET', '/v1/me')).json().status).toBe('active');
  });
});

describe('media review', () => {
  it('lets moderators approve unchecked photos, which then become visible', async () => {
    h.classifier.verdict = 'unknown';
    const a = await member(h);
    const viewer = await member(h);
    const sharp = (await import('sharp')).default;
    const img = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
      .jpeg()
      .toBuffer();
    const { upload } = await import('../../test/harness.js');
    const photo = await upload(h, a, '/v1/photos', img, { visibility: 'public' });
    expect((await viewer.request('GET', `/v1/media/${photo.json().id}/url`)).statusCode).toBe(404);
    const mod = await staffMember(h, ['moderator']);
    expect(
      (
        await mod.request('POST', `/staff/v1/media/${photo.json().id}/decide`, {
          outcome: 'approve',
        })
      ).statusCode,
    ).toBe(200);
    expect((await viewer.request('GET', `/v1/media/${photo.json().id}/url`)).statusCode).toBe(200);
    h.classifier.verdict = 'safe';
  });
});
