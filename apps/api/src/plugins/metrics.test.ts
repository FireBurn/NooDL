import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createHarness, member, type Harness } from '../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

describe('metrics', () => {
  it('do not exist without a token', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/metrics' })).statusCode).toBe(404);
  });

  it('need the token and contain route patterns, never IDs or personal data', async () => {
    const token = 'metrics-token-for-tests-0123456789';
    const app = await buildApp(
      { ...h.deps, config: { ...h.deps.config, metricsToken: token } },
      { logger: false, rateLimit: false },
    );
    try {
      const a = await member(h);
      await app.inject({
        method: 'GET',
        url: `/v1/profiles/${a.userId}`,
        headers: { authorization: `Bearer ${a.token}` },
      });
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/metrics',
            headers: { authorization: 'Bearer wrong' },
          })
        ).statusCode,
      ).toBe(404);
      const res = await app.inject({
        method: 'GET',
        url: '/metrics',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('route="/v1/profiles/:id"');
      expect(res.body).not.toContain(a.userId);
      expect(res.body).not.toContain(a.email);
    } finally {
      await app.close();
    }
  });
});
