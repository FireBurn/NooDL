import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { users } from '../../db/schema.js';
import {
  createHarness,
  lastEmailTo,
  makeRequester,
  member,
  staffMember,
  tokenFromLastEmail,
  type Harness,
} from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

describe('account recovery without email access', () => {
  it('answers the same whether or not the account exists', async () => {
    const a = await member(h);
    const anon = makeRequester(h);
    const details = 'I lost access to my old email address when I left my job.';
    const known = await anon('POST', '/v1/auth/recovery', {
      email: a.email,
      newEmail: 'new1@example.test',
      details,
    });
    const unknown = await anon('POST', '/v1/auth/recovery', {
      email: 'ghost@example.test',
      newEmail: 'new2@example.test',
      details,
    });
    expect(known.json()).toEqual(unknown.json());
  });

  it('moves the account to the new email only after review, and signs out everywhere', async () => {
    const a = await member(h);
    await makeRequester(h)('POST', '/v1/auth/recovery', {
      email: a.email,
      newEmail: 'recovered@example.test',
      details: 'My old email provider closed my mailbox.',
    });
    expect((await h.deps.db.select().from(users).where(eq(users.id, a.userId)))[0]?.email).toBe(
      a.email,
    );
    const reviewer = await staffMember(h, ['verification_reviewer']);
    const { requests } = (await reviewer.request('GET', '/staff/v1/recovery')).json();
    const mine = requests.find((r: { details: string }) => r.details.includes('closed my mailbox'));
    expect(mine).toBeDefined();
    expect(
      (
        await reviewer.request('POST', `/staff/v1/recovery/${mine.id}/decide`, {
          outcome: 'approved',
        })
      ).statusCode,
    ).toBe(200);
    expect((await h.deps.db.select().from(users).where(eq(users.id, a.userId)))[0]?.email).toBe(
      'recovered@example.test',
    );
    expect((await a.request('GET', '/v1/me')).statusCode).toBe(401);
    const token = tokenFromLastEmail(await lastEmailTo(h, 'recovered@example.test'));
    expect(
      (
        await makeRequester(h)('POST', '/v1/auth/password-reset/confirm', {
          token,
          password: 'a brand new passphrase',
        })
      ).statusCode,
    ).toBe(200);
  });

  it('is only for verification reviewers', async () => {
    const mod = await staffMember(h, ['moderator']);
    expect((await mod.request('GET', '/staff/v1/recovery')).statusCode).toBe(403);
  });
});
