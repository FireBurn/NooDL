import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { healthNudges, jobs, nudgeSends } from '../../db/schema.js';
import { runPeriodicJobs } from '../../jobs/index.js';
import { createHarness, member, type Harness } from '../../test/harness.js';

let h: Harness;
let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => {
  h = await createHarness();
  app = await buildApp(
    { ...h.deps, config: { ...h.deps.config, previewFeatures: ['exposure_notifications'] } },
    { logger: false, rateLimit: false },
  );
});
afterAll(async () => {
  await app.close();
  await h.close();
});

const call = (token: string, method: string, url: string, payload?: object) =>
  app.inject({
    method: method as 'GET',
    url,
    headers: { authorization: `Bearer ${token}`, 'x-noodl-platform': 'android' },
    ...(payload ? { payload } : {}),
  });

async function metPair() {
  const a = await member(h, { intents: ['hookups'] });
  const b = await member(h, { intents: ['hookups'] });
  await a.request('POST', '/v1/likes', { userId: b.userId });
  const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
    .conversationId as string;
  await a.request('POST', `/v1/conversations/${id}/stages/hooked_up/confirm`);
  await b.request('POST', `/v1/conversations/${id}/stages/hooked_up/confirm`);
  return { a, b, id };
}

async function runAfter(hours: number) {
  const saved = h.now.value;
  h.now.value = new Date(saved.getTime() + hours * 3_600_000);
  try {
    await runPeriodicJobs(h.deps);
  } finally {
    h.now.value = saved;
  }
}

describe('health nudges (model C, switched off by default)', () => {
  it('are switched off in the normal configuration', async () => {
    const { a, id } = await metPair();
    expect(
      (await a.request('POST', '/v1/health/nudges', { conversationIds: [id] })).statusCode,
    ).toBe(451);
  });

  it('reach only mutually confirmed contacts, after a delay, without saying who sent them', async () => {
    const { a, b, id } = await metPair();
    const res = await call(a.token, 'POST', '/v1/health/nudges', { conversationIds: [id] });
    expect(res.statusCode).toBe(202);
    expect(res.body).not.toContain(b.userId);
    await runAfter(1);
    expect((await call(b.token, 'GET', '/v1/health/nudges')).json().nudges).toHaveLength(0);
    await runAfter(73);
    const got = (await call(b.token, 'GET', '/v1/health/nudges')).json();
    expect(got.nudges).toHaveLength(1);
    expect(got.nudges[0].text).toMatch(/does not mean you have an infection/);
    const stored = JSON.stringify(await h.deps.db.select().from(healthNudges));
    expect(stored).not.toContain(a.userId);
    const sends = JSON.stringify(await h.deps.db.select().from(nudgeSends));
    expect(sends).not.toContain(b.userId);
    const spent = JSON.stringify(await h.deps.db.select().from(jobs));
    expect(spent).not.toContain(b.userId);
  });

  it('refuse people without a mutually confirmed meeting', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
      .conversationId as string;
    await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    expect(
      (await call(a.token, 'POST', '/v1/health/nudges', { conversationIds: [id] })).statusCode,
    ).toBe(400);
  });

  it('limit senders to once a month', async () => {
    const { a, id } = await metPair();
    expect(
      (await call(a.token, 'POST', '/v1/health/nudges', { conversationIds: [id] })).statusCode,
    ).toBe(202);
    expect(
      (await call(a.token, 'POST', '/v1/health/nudges', { conversationIds: [id] })).statusCode,
    ).toBe(409);
  });
});
