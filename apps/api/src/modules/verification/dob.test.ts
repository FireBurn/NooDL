import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reports, users, verificationChecks } from '../../db/schema.js';
import {
  createHarness,
  member,
  staffMember,
  type Harness,
  type StaffClient,
} from '../../test/harness.js';

let h: Harness;
let reviewer: StaffClient;
beforeAll(async () => {
  h = await createHarness();
  reviewer = await staffMember(h, ['verification_reviewer']);
});
afterAll(async () => {
  await h.close();
});

async function pendingFor(userId: string) {
  const { changes } = (await reviewer.request('GET', '/staff/v1/date-of-birth-changes')).json();
  const [user] = await h.deps.db.select().from(users).where(eq(users.id, userId));
  return (changes as { id: string; currentDateOfBirth: string }[]).find(
    (c) => c.currentDateOfBirth === user?.dateOfBirth,
  );
}

describe('date of birth changes', () => {
  it('are reviewed, not applied directly, and an approval requires a new age check', async () => {
    const a = await member(h);
    await h.deps.db
      .insert(verificationChecks)
      .values({
        userId: a.userId,
        check: 'age',
        state: 'passed',
        decidedAt: h.now.value,
        expiresAt: new Date('2030-01-01'),
      });
    expect(
      (
        await a.request('POST', '/v1/account/date-of-birth', {
          dateOfBirth: '1994-05-05',
          reason: 'I typed the wrong year.',
        })
      ).statusCode,
    ).toBe(202);
    expect((await a.request('GET', '/v1/me')).json().age).toBe(31);
    const change = await pendingFor(a.userId);
    await reviewer.request('POST', `/staff/v1/date-of-birth-changes/${change?.id}/decide`, {
      outcome: 'approved',
    });
    const me = (await a.request('GET', '/v1/me')).json();
    expect(me.age).toBe(32);
    expect(me.verification.checks.find((c: { check: string }) => c.check === 'age').state).toBe(
      'expired',
    );
  });

  it('opens an urgent case if the corrected date makes someone under 18', async () => {
    const a = await member(h);
    await a.request('POST', '/v1/account/date-of-birth', {
      dateOfBirth: '2010-01-01',
      reason: 'Correcting my birthday.',
    });
    const change = await pendingFor(a.userId);
    await reviewer.request('POST', `/staff/v1/date-of-birth-changes/${change?.id}/decide`, {
      outcome: 'approved',
    });
    const cases = await h.deps.db.select().from(reports).where(eq(reports.subjectId, a.userId));
    expect(cases[0]?.priority).toBe('urgent');
  });

  it('allows one pending change at a time', async () => {
    const a = await member(h);
    await a.request('POST', '/v1/account/date-of-birth', {
      dateOfBirth: '1990-01-01',
      reason: 'First request.',
    });
    expect(
      (
        await a.request('POST', '/v1/account/date-of-birth', {
          dateOfBirth: '1991-01-01',
          reason: 'Second request.',
        })
      ).statusCode,
    ).toBe(409);
  });
});
