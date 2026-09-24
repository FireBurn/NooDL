import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { rateLimits } from '../db/schema.js';
import { createHarness, type Harness } from '../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

describe('PostgreSQL rate-limit store', () => {
  it('enforces route limits across app instances sharing the database', async () => {
    const config = { ...h.deps.config, rateLimitStore: 'postgres' as const };
    const one = await buildApp({ ...h.deps, config }, { logger: false, rateLimit: true });
    const two = await buildApp({ ...h.deps, config }, { logger: false, rateLimit: true });
    try {
      const attempt = (app: typeof one) =>
        app.inject({
          method: 'POST',
          url: '/v1/auth/login',
          payload: { email: 'nobody@example.test', password: 'wrong password' },
        });
      const codes: number[] = [];
      for (let i = 0; i < 11; i += 1)
        codes.push((await attempt(i % 2 === 0 ? one : two)).statusCode);
      expect(codes.slice(0, 10).every((c) => c === 400)).toBe(true);
      expect(codes[10]).toBe(429);
      const rows = await h.deps.db.select().from(rateLimits);
      expect(rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(rows)).not.toContain('127.0.0.1');
    } finally {
      await one.close();
      await two.close();
    }
  });
});
