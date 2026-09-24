import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { diaryEntries } from '../../db/schema.js';
import { createHarness, member, type Harness } from '../../test/harness.js';

let h: Harness;
let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => {
  h = await createHarness();
  app = await buildApp(
    { ...h.deps, config: { ...h.deps.config, previewFeatures: ['encounter_diary'] } },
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

describe('private encounter diary', () => {
  it('is switched off in the normal configuration', async () => {
    const a = await member(h);
    expect((await a.request('GET', '/v1/diary')).statusCode).toBe(451);
  });

  it('stores entries encrypted and shows them only to their owner', async () => {
    const a = await member(h);
    const b = await member(h);
    const created = await call(a.token, 'POST', '/v1/diary', {
      occurredOn: '2026-09-20',
      note: 'DIARY-SECRET-NOTE',
    });
    expect(created.statusCode).toBe(201);
    const rows = await h.deps.db.select().from(diaryEntries);
    expect(JSON.stringify(rows)).not.toContain('DIARY-SECRET-NOTE');
    expect((await call(a.token, 'GET', '/v1/diary')).json().entries[0].note).toBe(
      'DIARY-SECRET-NOTE',
    );
    expect((await call(b.token, 'GET', '/v1/diary')).json().entries).toEqual([]);
    expect((await call(b.token, 'DELETE', `/v1/diary/${created.json().id}`)).statusCode).toBe(404);
  });

  it('never appears in other people’s views of the owner', async () => {
    const a = await member(h, { intents: ['friends'] });
    const b = await member(h, { intents: ['friends'] });
    await call(a.token, 'POST', '/v1/diary', { occurredOn: '2026-09-20', note: 'ANOTHER-SECRET' });
    const bodies = [
      (await call(b.token, 'GET', `/v1/profiles/${a.userId}`)).body,
      (await call(b.token, 'GET', '/v1/discovery?limit=50')).body,
    ];
    for (const body of bodies) expect(body).not.toContain('ANOTHER-SECRET');
  });

  it('is included in the owner’s data export', async () => {
    const a = await member(h);
    await call(a.token, 'POST', '/v1/diary', { occurredOn: '2026-09-21', note: 'EXPORT-ME' });
    expect((await call(a.token, 'GET', '/v1/account/export')).json().diary[0].note).toBe(
      'EXPORT-ME',
    );
  });
});
