import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, makeRequester, member, type Harness } from '../../test/harness.js';
import { SoftAuthenticator } from '../../test/softAuthenticator.js';

let h: Harness;
const ORIGIN = 'http://localhost:8081';
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

async function enrol(
  client: Awaited<ReturnType<typeof member>>,
  device = new SoftAuthenticator('localhost', ORIGIN),
) {
  const { challengeId, options } = (
    await client.request('POST', '/v1/auth/passkeys/register/options')
  ).json();
  const res = await client.request('POST', '/v1/auth/passkeys/register/verify', {
    challengeId,
    response: device.register(options.challenge),
    label: 'Test key',
  });
  return { device, res };
}

async function signInWith(device: SoftAuthenticator, platform: 'android' | 'web' = 'android') {
  const anon = makeRequester(h, undefined, platform);
  const { challengeId, options } = (await anon('POST', '/v1/auth/passkeys/login/options')).json();
  return anon('POST', '/v1/auth/passkeys/login/verify', {
    challengeId,
    response: device.authenticate(options.challenge),
  });
}

describe('passkeys', () => {
  it('can be added and then used to sign in without a password', async () => {
    const a = await member(h);
    const { device, res } = await enrol(a);
    expect(res.statusCode).toBe(201);
    const login = await signInWith(device);
    expect(login.statusCode).toBe(200);
    const token = login.json().token as string;
    expect((await makeRequester(h, token)('GET', '/v1/me')).json().id).toBe(a.userId);
  });

  it('refuses a challenge used twice', async () => {
    const a = await member(h);
    const { device } = await enrol(a);
    const anon = makeRequester(h);
    const { challengeId, options } = (await anon('POST', '/v1/auth/passkeys/login/options')).json();
    const response = device.authenticate(options.challenge);
    expect(
      (await anon('POST', '/v1/auth/passkeys/login/verify', { challengeId, response })).statusCode,
    ).toBe(200);
    expect(
      (await anon('POST', '/v1/auth/passkeys/login/verify', { challengeId, response })).statusCode,
    ).toBe(400);
  });

  it('refuses signatures from the wrong key or origin', async () => {
    const a = await member(h);
    const { device } = await enrol(a);
    const anon = makeRequester(h);
    const { challengeId, options } = (await anon('POST', '/v1/auth/passkeys/login/options')).json();
    const impostor = new SoftAuthenticator('localhost', ORIGIN);
    const forged = impostor.authenticate(options.challenge);
    forged.id = device.credentialId.toString('base64url');
    forged.rawId = forged.id;
    expect(
      (await anon('POST', '/v1/auth/passkeys/login/verify', { challengeId, response: forged }))
        .statusCode,
    ).toBe(400);

    const phishing = new SoftAuthenticator('localhost', 'https://evil.example');
    const b = await member(h);
    const { res } = await enrol(b, phishing);
    expect(res.statusCode).toBe(400);
  });

  it('can only be listed and removed by their owner, and removal stops sign-in', async () => {
    const a = await member(h);
    const other = await member(h);
    const { device } = await enrol(a);
    const id = device.credentialId.toString('base64url');
    expect((await other.request('GET', '/v1/auth/passkeys')).json().passkeys).toHaveLength(0);
    expect((await other.request('DELETE', `/v1/auth/passkeys/${id}`)).statusCode).toBe(404);
    expect((await a.request('DELETE', `/v1/auth/passkeys/${id}`)).statusCode).toBe(204);
    expect((await signInWith(device)).statusCode).toBe(400);
  });

  it('sets a cookie, not a token, for the web', async () => {
    const a = await member(h);
    const { device } = await enrol(a);
    const login = await signInWith(device, 'web');
    expect(login.json().token).toBeUndefined();
    expect(String(login.headers['set-cookie'])).toContain('HttpOnly');
  });
});
