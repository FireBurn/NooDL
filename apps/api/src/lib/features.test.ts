import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createHarness, makeRequester, member, type Harness } from '../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

describe('kill switches and operations', () => {
  it('switch features off everywhere without a release', async () => {
    const config = {
      ...h.deps.config,
      disabledFeatures: ['registration', 'chat_requests', 'health_reminders'],
    };
    const app = await buildApp({ ...h.deps, config }, { logger: false, rateLimit: false });
    try {
      const reg = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: {
          email: 'off@example.test',
          password: 'long enough password',
          dateOfBirth: '1990-01-01',
          country: 'GB',
          acceptedTerms: true,
        },
      });
      expect(reg.statusCode).toBe(451);
      expect(reg.json().error.code).toBe('temporarily_unavailable');
      const a = await member(h);
      const me = await app.inject({
        method: 'GET',
        url: '/v1/me',
        headers: { authorization: `Bearer ${a.token}`, 'x-noodl-platform': 'android' },
      });
      expect(me.json().features.health_reminders).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('reports readiness', async () => {
    expect((await makeRequester(h)('GET', '/ready')).json()).toEqual({ status: 'ready' });
  });

  it('gives new accounts a lower daily request limit', async () => {
    const sender = await member(h, { intents: ['friends'] });
    let last = 0;
    for (let i = 0; i < 6; i += 1) {
      const target = await member(h, { intents: ['friends'] });
      await target.request('PUT', '/v1/preferences/contact', { firstContact: 'anyone_eligible' });
      last = (
        await sender.request('POST', '/v1/chat-requests', {
          recipientId: target.userId,
          message: 'hi',
        })
      ).statusCode;
    }
    expect(last).toBe(409);
  });

  it('includes the emergency number for the person’s country', async () => {
    const a = await member(h);
    expect((await a.request('GET', '/v1/me')).json().country.emergencyNumber).toBe('999');
  });
});
