import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { createHarness, member, type Harness } from '../../test/harness.js';

let h: Harness;
let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => {
  h = await createHarness();
  app = await buildApp(
    { ...h.deps, config: { ...h.deps.config, previewFeatures: ['vouches'] } },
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

async function metFriends(subject?: Awaited<ReturnType<typeof member>>, intents = ['friends']) {
  const a = await member(h, { intents, interests: ['hiking'] });
  const b = subject ?? (await member(h, { intents, interests: ['hiking'] }));
  await a.request('POST', '/v1/likes', { userId: b.userId });
  const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
    .conversationId as string;
  await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
  await b.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
  return { a, b, id };
}

describe('vouches (best guess, switched off by default)', () => {
  it('are switched off in the normal configuration', async () => {
    const { a, id } = await metFriends();
    expect(
      (await a.request('POST', `/v1/conversations/${id}/vouches`, { kind: 'kind' })).statusCode,
    ).toBe(451);
  });

  it('are only for friendship or chat connections after a mutually confirmed meeting', async () => {
    const dates = await metFriends(undefined, ['dates']);
    expect(
      (await call(dates.a.token, 'POST', `/v1/conversations/${dates.id}/vouches`, { kind: 'kind' }))
        .statusCode,
    ).toBe(409);
    const a = await member(h, { intents: ['friends'] });
    const b = await member(h, { intents: ['friends'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
      .conversationId as string;
    await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    expect(
      (await call(a.token, 'POST', `/v1/conversations/${id}/vouches`, { kind: 'kind' })).statusCode,
    ).toBe(403);
  });

  it('appear publicly only once accepted by the subject and given by at least three people', async () => {
    const subject = await member(h, { intents: ['friends'], interests: ['hiking'] });
    for (let i = 0; i < 3; i += 1) {
      const { a, id } = await metFriends(subject);
      expect(
        (
          await call(a.token, 'POST', `/v1/conversations/${id}/vouches`, {
            kind: 'shared_interest',
            interest: 'Hiking',
          })
        ).statusCode,
      ).toBe(201);
    }
    const viewer = await member(h, { intents: ['friends'] });
    const before = (await call(viewer.token, 'GET', `/v1/profiles/${subject.userId}`)).json();
    expect(before.vouches).toEqual([]);
    const mine = (await call(subject.token, 'GET', '/v1/vouches')).json().vouches as {
      id: string;
    }[];
    for (const v of mine.slice(0, 2))
      await call(subject.token, 'PUT', `/v1/vouches/${v.id}`, { status: 'accepted' });
    expect(
      (await call(viewer.token, 'GET', `/v1/profiles/${subject.userId}`)).json().vouches,
    ).toEqual([]);
    await call(subject.token, 'PUT', `/v1/vouches/${mine[2]?.id}`, { status: 'accepted' });
    const after = (await call(viewer.token, 'GET', `/v1/profiles/${subject.userId}`)).json();
    expect(after.vouches).toEqual([{ label: 'Great to share hiking with', count: 3 }]);
    for (const v of after.vouches) expect(Object.keys(v).sort()).toEqual(['count', 'label']);
  });

  it('only name interests the subject shows publicly', async () => {
    const { a, id } = await metFriends();
    expect(
      (
        await call(a.token, 'POST', `/v1/conversations/${id}/vouches`, {
          kind: 'shared_interest',
          interest: 'poker',
        })
      ).statusCode,
    ).toBe(400);
  });
});
