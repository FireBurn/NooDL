import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import type { Harness } from '../test/harness.js';
import { createHarness } from '../test/harness.js';

let h: Harness;
const lines: string[] = [];
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  h = await createHarness();
  app = await buildApp(
    { ...h.deps, config: { ...h.deps.config, logLevel: 'trace' } },
    { logStream: { write: (l) => lines.push(l) } },
  );
});
afterAll(async () => {
  await app.close();
  await h.close();
});

describe('request logs', () => {
  it('never contain passwords, tokens, emails, dates of birth or message text', async () => {
    const email = 'log.check@example.test';
    const password = 'secret log passphrase 123';
    await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: { email, password, dateOfBirth: '1991-02-03', country: 'GB', acceptedTerms: true },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'x-noodl-platform': 'android' },
      payload: { email, password },
    });
    const token = login.json().token as string;
    await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: { authorization: `Bearer ${token}` },
    });
    await app.inject({
      method: 'PUT',
      url: '/v1/profile',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        nickname: 'LogCheck',
        intents: ['chat'],
        bio: { value: 'very private bio text', visibility: 'private' },
      },
    });
    const web = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'x-noodl-platform': 'web' },
      payload: { email, password },
    });
    const cookie = String(web.headers['set-cookie']).split(';')[0] as string;
    await app.inject({ method: 'GET', url: '/v1/me', headers: { cookie } });
    const all = lines.join('\n');
    expect(lines.length).toBeGreaterThan(5);
    for (const secret of [
      email,
      password,
      token,
      '1991-02-03',
      'very private bio text',
      cookie.split('=')[1] as string,
    ]) {
      expect(all).not.toContain(secret);
    }
  });
});
