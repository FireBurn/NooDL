import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountTokens, sessions, users } from '../../db/schema.js';
import {
  createHarness,
  lastEmailTo,
  makeRequester,
  signUp,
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

const password = 'correct horse battery staple';

function registration(overrides: Record<string, unknown> = {}) {
  return {
    email: `new.${Math.random().toString(36).slice(2)}@example.test`,
    password,
    dateOfBirth: '1990-01-01',
    country: 'GB',
    acceptedTerms: true,
    ...overrides,
  };
}

describe('registration', () => {
  it('creates a pending account and sends a confirmation link', async () => {
    const anon = makeRequester(h);
    const body = registration();
    const res = await anon('POST', '/v1/auth/register', body);
    expect(res.statusCode).toBe(202);
    const [user] = await h.deps.db.select().from(users).where(eq(users.email, body.email));
    expect(user?.status).toBe('pending_email');
    expect(user?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await lastEmailTo(h, body.email)).toContain('/confirm-email#token=');
  });

  it('refuses anyone under 18 and stores nothing', async () => {
    const anon = makeRequester(h);
    // 18th birthday is 25 September 2026; the harness clock is 24 September 2026.
    const body = registration({ dateOfBirth: '2008-09-25' });
    const res = await anon('POST', '/v1/auth/register', body);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('age_requirement');
    expect(await h.deps.db.select().from(users).where(eq(users.email, body.email))).toHaveLength(0);
  });

  it('accepts someone on their 18th birthday', async () => {
    const res = await makeRequester(h)(
      'POST',
      '/v1/auth/register',
      registration({ dateOfBirth: '2008-09-24' }),
    );
    expect(res.statusCode).toBe(202);
  });

  it('refuses countries that are not open', async () => {
    const res = await makeRequester(h)(
      'POST',
      '/v1/auth/register',
      registration({ country: 'ZZ' }),
    );
    expect(res.statusCode).toBe(451);
    expect(res.json().error.code).toBe('country_unavailable');
  });

  it('requires acceptance of the terms', async () => {
    const res = await makeRequester(h)(
      'POST',
      '/v1/auth/register',
      registration({ acceptedTerms: false }),
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields.acceptedTerms).toBeDefined();
  });

  it('rejects short passwords and impossible dates with field errors', async () => {
    const res = await makeRequester(h)(
      'POST',
      '/v1/auth/register',
      registration({ password: 'short', dateOfBirth: '1990-02-30' }),
    );
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().error.fields).sort()).toEqual(['dateOfBirth', 'password']);
  });

  it('gives the same response for an existing email, without revealing the account', async () => {
    const anon = makeRequester(h);
    const body = registration();
    await anon('POST', '/v1/auth/register', body);
    const again = await anon('POST', '/v1/auth/register', {
      ...body,
      password: 'another long password',
    });
    expect(again.statusCode).toBe(202);
    expect(again.json()).toEqual({ status: 'check_email' });
    expect(await lastEmailTo(h, body.email)).toContain('already has an account');
  });
});

describe('login and sessions', () => {
  it('uses one error for unknown email and wrong password', async () => {
    const person = await signUp(h);
    const anon = makeRequester(h);
    const wrong = await anon('POST', '/v1/auth/login', {
      email: person.email,
      password: 'wrong password here',
    });
    const unknown = await anon('POST', '/v1/auth/login', {
      email: 'nobody@example.test',
      password: 'wrong password here',
    });
    expect(wrong.statusCode).toBe(400);
    expect(unknown.statusCode).toBe(400);
    expect(wrong.json()).toEqual(unknown.json());
  });

  it('stores only a hash of the session token', async () => {
    const person = await signUp(h);
    const rows = await h.deps.db.select().from(sessions).where(eq(sessions.userId, person.userId));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.tokenHash).not.toBe(person.token);
  });

  it('sets an HttpOnly SameSite cookie for the web and returns no token in the body', async () => {
    const person = await signUp(h);
    const res = await makeRequester(h, undefined, 'web')('POST', '/v1/auth/login', {
      email: person.email,
      password,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toBeUndefined();
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
  });

  it('requires the CSRF header for state-changing cookie requests', async () => {
    const person = await signUp(h);
    const login = await makeRequester(h, undefined, 'web')('POST', '/v1/auth/login', {
      email: person.email,
      password,
    });
    const cookie = String(login.headers['set-cookie']).split(';')[0] as string;
    const withoutHeader = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie },
    });
    expect(withoutHeader.statusCode).toBe(403);
    const readOnly = await h.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie } });
    expect(readOnly.statusCode).toBe(200);
    const withHeader = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie, 'x-noodl-csrf': '1' },
    });
    expect(withHeader.statusCode).toBe(204);
  });

  it('lists sessions and revokes one, which stops it working', async () => {
    const person = await signUp(h);
    const second = await makeRequester(h)('POST', '/v1/auth/login', {
      email: person.email,
      password,
      deviceLabel: 'Tablet',
    });
    const secondToken = second.json().token as string;
    const list = await person.request('GET', '/v1/auth/sessions');
    expect(list.json().sessions).toHaveLength(2);
    const tablet = list
      .json()
      .sessions.find((s: { deviceLabel: string }) => s.deviceLabel === 'Tablet');
    expect((await person.request('DELETE', `/v1/auth/sessions/${tablet.id}`)).statusCode).toBe(204);
    expect((await makeRequester(h, secondToken)('GET', '/v1/me')).statusCode).toBe(401);
  });

  it('cannot revoke another person’s session', async () => {
    const a = await signUp(h);
    const b = await signUp(h);
    const [bSession] = await h.deps.db.select().from(sessions).where(eq(sessions.userId, b.userId));
    const res = await a.request('DELETE', `/v1/auth/sessions/${bSession?.id}`);
    expect(res.statusCode).toBe(404);
    expect((await b.request('GET', '/v1/me')).statusCode).toBe(200);
  });

  it('logs out everywhere', async () => {
    const person = await signUp(h);
    const other = await makeRequester(h)('POST', '/v1/auth/login', {
      email: person.email,
      password,
    });
    expect((await person.request('POST', '/v1/auth/logout-everywhere')).statusCode).toBe(204);
    expect((await person.request('GET', '/v1/me')).statusCode).toBe(401);
    expect((await makeRequester(h, other.json().token)('GET', '/v1/me')).statusCode).toBe(401);
  });

  it('rejects expired sessions', async () => {
    const person = await signUp(h);
    const saved = h.now.value;
    h.now.value = new Date(saved.getTime() + 31 * 24 * 3600 * 1000);
    try {
      expect((await person.request('GET', '/v1/me')).statusCode).toBe(401);
    } finally {
      h.now.value = saved;
    }
  });
});

describe('account state gates', () => {
  it('keeps unconfirmed and unverified accounts out of service routes but allows account routes', async () => {
    for (const status of ['pending_email', 'pending_verification'] as const) {
      const person = await signUp(h, { status });
      expect((await person.request('GET', '/v1/me')).json().status).toBe(status);
      const res = await person.request('GET', '/v1/discovery');
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe(`account_${status}`);
    }
  });

  it('refuses unauthenticated requests to service routes', async () => {
    expect((await makeRequester(h)('GET', '/v1/discovery')).statusCode).toBe(401);
  });

  it('lifts a suspension once it has expired', async () => {
    const person = await signUp(h);
    await h.deps.db
      .update(users)
      .set({ status: 'suspended', suspendedUntil: new Date(h.now.value.getTime() + 60_000) })
      .where(eq(users.id, person.userId));
    expect((await person.request('GET', '/v1/discovery')).statusCode).toBe(403);
    const saved = h.now.value;
    h.now.value = new Date(saved.getTime() + 120_000);
    try {
      expect((await person.request('GET', '/v1/me')).json().status).toBe('active');
    } finally {
      h.now.value = saved;
    }
  });
});

describe('email confirmation', () => {
  it('moves the account to pending verification, once', async () => {
    const person = await signUp(h, { status: 'pending_email' });
    const token = tokenFromLastEmail(await lastEmailTo(h, person.email));
    const anon = makeRequester(h);
    expect((await anon('POST', '/v1/auth/confirm-email', { token })).statusCode).toBe(200);
    expect((await person.request('GET', '/v1/me')).json().status).toBe('pending_verification');
    const reuse = await anon('POST', '/v1/auth/confirm-email', { token });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().error.code).toBe('invalid_token');
  });

  it('invalidates older links when a new one is sent', async () => {
    const person = await signUp(h, { status: 'pending_email' });
    const first = tokenFromLastEmail(await lastEmailTo(h, person.email));
    expect((await person.request('POST', '/v1/auth/resend-confirmation')).statusCode).toBe(202);
    expect(
      (await makeRequester(h)('POST', '/v1/auth/confirm-email', { token: first })).statusCode,
    ).toBe(400);
  });

  it('rejects expired links', async () => {
    const person = await signUp(h, { status: 'pending_email' });
    const token = tokenFromLastEmail(await lastEmailTo(h, person.email));
    const saved = h.now.value;
    h.now.value = new Date(saved.getTime() + 25 * 3600 * 1000);
    try {
      expect((await makeRequester(h)('POST', '/v1/auth/confirm-email', { token })).statusCode).toBe(
        400,
      );
    } finally {
      h.now.value = saved;
    }
  });
});

describe('password reset and change', () => {
  it('gives the same response whether or not the account exists', async () => {
    const anon = makeRequester(h);
    const unknown = await anon('POST', '/v1/auth/password-reset', { email: 'ghost@example.test' });
    const person = await signUp(h);
    const known = await anon('POST', '/v1/auth/password-reset', { email: person.email });
    expect(unknown.statusCode).toBe(202);
    expect(known.json()).toEqual(unknown.json());
  });

  it('resets the password, revokes every session and cannot be reused', async () => {
    const person = await signUp(h);
    const anon = makeRequester(h);
    await anon('POST', '/v1/auth/password-reset', { email: person.email });
    const token = tokenFromLastEmail(await lastEmailTo(h, person.email));
    const newPassword = 'a completely new passphrase';
    expect(
      (await anon('POST', '/v1/auth/password-reset/confirm', { token, password: newPassword }))
        .statusCode,
    ).toBe(200);
    expect((await person.request('GET', '/v1/me')).statusCode).toBe(401);
    expect(
      (await anon('POST', '/v1/auth/login', { email: person.email, password })).statusCode,
    ).toBe(400);
    expect(
      (await anon('POST', '/v1/auth/login', { email: person.email, password: newPassword }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await anon('POST', '/v1/auth/password-reset/confirm', {
          token,
          password: 'yet another passphrase',
        })
      ).statusCode,
    ).toBe(400);
  });

  it('stores reset tokens only as hashes', async () => {
    const person = await signUp(h);
    await makeRequester(h)('POST', '/v1/auth/password-reset', { email: person.email });
    const token = tokenFromLastEmail(await lastEmailTo(h, person.email));
    const rows = await h.deps.db
      .select()
      .from(accountTokens)
      .where(eq(accountTokens.userId, person.userId));
    expect(rows.some((r) => r.tokenHash === token)).toBe(false);
  });

  it('changes the password with the current one and signs out other sessions only', async () => {
    const person = await signUp(h);
    const other = await makeRequester(h)('POST', '/v1/auth/login', {
      email: person.email,
      password,
    });
    const wrong = await person.request('POST', '/v1/auth/password', {
      currentPassword: 'not it at all',
      newPassword: 'fresh long passphrase',
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await person.request('POST', '/v1/auth/password', {
      currentPassword: password,
      newPassword: 'fresh long passphrase',
    });
    expect(ok.statusCode).toBe(200);
    expect((await person.request('GET', '/v1/me')).statusCode).toBe(200);
    expect((await makeRequester(h, other.json().token)('GET', '/v1/me')).statusCode).toBe(401);
  });
});

describe('rate limiting', () => {
  it('limits repeated login attempts', async () => {
    const limited = await createHarness({ rateLimit: true });
    try {
      const anon = makeRequester(limited);
      let last = 0;
      for (let i = 0; i < 11; i += 1) {
        last = (
          await anon('POST', '/v1/auth/login', {
            email: 'x@example.test',
            password: 'wrong password',
          })
        ).statusCode;
      }
      expect(last).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
