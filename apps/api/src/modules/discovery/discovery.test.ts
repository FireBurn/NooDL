import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, member, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

async function discover(
  client: {
    request: (m: string, u: string) => Promise<{ json: () => { people: { id: string }[] } }>;
  },
  mode = 'anywhere',
) {
  return (await client.request('GET', `/v1/discovery?mode=${mode}&limit=50`))
    .json()
    .people.map((p) => p.id);
}

describe('discovery eligibility', () => {
  it('requires a shared intent', async () => {
    const friendsOnly = await member(h, { intents: ['friends'] });
    const hookupsOnly = await member(h, { intents: ['hookups'] });
    expect(await discover(friendsOnly)).not.toContain(hookupsOnly.userId);
    expect(await discover(hookupsOnly)).not.toContain(friendsOnly.userId);
  });

  it('applies gender and age preferences in both directions', async () => {
    const seeker = await member(h, {
      genders: ['man'],
      interestedInGenders: ['man'],
      intents: ['relationship'],
    });
    const woman = await member(h, { genders: ['woman'], intents: ['relationship'] });
    const man = await member(h, { genders: ['man'], intents: ['relationship'] });
    const manWantingWomen = await member(h, {
      genders: ['man'],
      interestedInGenders: ['woman'],
      intents: ['relationship'],
    });
    const olderMan = await member(h, {
      genders: ['man'],
      intents: ['relationship'],
      dateOfBirth: '1960-01-01',
      ageRange: [50, 80],
    });
    const seen = await discover(seeker);
    expect(seen).toContain(man.userId);
    expect(seen).not.toContain(woman.userId);
    expect(seen).not.toContain(manWantingWomen.userId);
    expect(seen).not.toContain(olderMan.userId);
  });

  it('never shows someone who blocked the viewer, or whom the viewer blocked', async () => {
    const a = await member(h, { intents: ['chat'] });
    const b = await member(h, { intents: ['chat'] });
    expect(await discover(a)).toContain(b.userId);
    await b.request('POST', '/v1/blocks', { userId: a.userId });
    expect(await discover(a)).not.toContain(b.userId);
    expect(await discover(b)).not.toContain(a.userId);
    expect((await a.request('GET', `/v1/profiles/${b.userId}`)).statusCode).toBe(404);
    expect((await b.request('GET', `/v1/profiles/${a.userId}`)).statusCode).toBe(404);
  });

  it('does not show people already passed, and undo brings them back', async () => {
    const a = await member(h, { intents: ['relationship', 'chat'] });
    const b = await member(h, { intents: ['relationship', 'chat'] });
    await a.request('POST', '/v1/passes', { userId: b.userId });
    expect(await discover(a)).not.toContain(b.userId);
    await a.request('DELETE', '/v1/passes/last');
    expect(await discover(a)).toContain(b.userId);
  });

  it('explains suggestions using only visible information', async () => {
    const a = await member(h, { intents: ['dates'], interests: ['Climbing', 'hidden hobby'] });
    const b = await member(h, {
      intents: ['dates'],
      interests: ['climbing', 'hidden hobby'],
      interestsVisibility: 'private',
    });
    const c = await member(h, { intents: ['dates'], interests: ['climbing'] });
    const people = (await a.request('GET', '/v1/discovery?limit=50')).json().people as {
      id: string;
      reasons: string[];
    }[];
    const forB = people.find((p) => p.id === b.userId);
    const forC = people.find((p) => p.id === c.userId);
    expect(forB?.reasons.join(' ')).not.toContain('hidden hobby');
    expect(forB?.reasons.join(' ')).not.toMatch(/climbing/i);
    expect(forC?.reasons).toContain('You both like climbing');
  });
});

describe('browse by interest', () => {
  it('finds people who show that interest publicly, and nobody else', async () => {
    const viewer = await member(h, { intents: ['friends'], interests: [] });
    const hiker = await member(h, { intents: ['friends'], interests: ['Hiking'] });
    const secretHiker = await member(h, {
      intents: ['friends'],
      interests: ['hiking'],
      interestsVisibility: 'matches',
    });
    const gamer = await member(h, { intents: ['friends'], interests: ['gaming'] });
    const ids = (
      (await viewer.request('GET', '/v1/discovery?interest=hiking&limit=50')).json().people as {
        id: string;
      }[]
    ).map((p) => p.id);
    expect(ids).toContain(hiker.userId);
    expect(ids).not.toContain(secretHiker.userId);
    expect(ids).not.toContain(gamer.userId);
  });
});

describe('positive preferences', () => {
  it('raise people with appealing visible traits without hiding anyone else', async () => {
    const viewer = await member(h, { intents: ['relationship'], interests: [] });
    const plain = await member(h, { intents: ['relationship'], interests: [] });
    const appealing = await member(h, { intents: ['relationship'], interests: [] });
    await appealing.request('PUT', '/v1/profile', { hair: { value: 'red', visibility: 'public' } });
    const hidden = await member(h, { intents: ['relationship'], interests: [] });
    await hidden.request('PUT', '/v1/profile', { hair: { value: 'red', visibility: 'private' } });
    expect(
      (
        await viewer.request('PUT', '/v1/preferences/appeal', {
          interests: [],
          hair: ['red'],
          eyes: [],
          builds: [],
        })
      ).statusCode,
    ).toBe(200);
    const people = (await viewer.request('GET', '/v1/discovery?limit=50')).json().people as {
      id: string;
      reasons: string[];
    }[];
    const ids = people.map((p) => p.id);
    expect(ids).toContain(plain.userId);
    expect(ids).toContain(hidden.userId);
    expect(ids.indexOf(appealing.userId)).toBeLessThan(ids.indexOf(plain.userId));
    expect(people.find((p) => p.id === appealing.userId)?.reasons).toContain(
      'Matches things you said appeal to you',
    );
    // A private field must not influence ranking or explanations.
    expect(people.find((p) => p.id === hidden.userId)?.reasons).not.toContain(
      'Matches things you said appeal to you',
    );
  });

  it('are private to their owner', async () => {
    const a = await member(h);
    await a.request('PUT', '/v1/preferences/appeal', {
      interests: ['secret appeal'],
      hair: [],
      eyes: [],
      builds: [],
    });
    const b = await member(h);
    expect((await b.request('GET', `/v1/profiles/${a.userId}`)).body).not.toContain(
      'secret appeal',
    );
  });

  it('do not accept ethnicity', async () => {
    const a = await member(h);
    const res = await a.request('PUT', '/v1/preferences/appeal', {
      interests: [],
      hair: [],
      eyes: [],
      builds: [],
      ethnicity: ['x'],
    });
    expect((await a.request('GET', '/v1/preferences/appeal')).json()).not.toHaveProperty(
      'ethnicity',
    );
    expect(res.statusCode).toBe(200);
  });
});

describe('learnt preferences', () => {
  it('learn nothing unless the person opts in', async () => {
    const a = await member(h, { intents: ['friends'], interests: [] });
    const b = await member(h, { intents: ['friends'], interests: ['kayaking'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    expect((await a.request('GET', '/v1/preferences/learning')).json()).toEqual({
      enabled: false,
      interests: {},
    });
  });

  it('learn only public interests of liked people, show what was learnt, and can be reset or switched off', async () => {
    const a = await member(h, { intents: ['friends'], interests: [] });
    await a.request('PUT', '/v1/preferences/learning', { enabled: true });
    for (let i = 0; i < 2; i += 1) {
      const liked = await member(h, { intents: ['friends'], interests: ['kayaking'] });
      await a.request('POST', '/v1/likes', { userId: liked.userId });
    }
    const hiddenInterest = await member(h, {
      intents: ['friends'],
      interests: ['secret-hobby'],
      interestsVisibility: 'matches',
    });
    await a.request('POST', '/v1/likes', { userId: hiddenInterest.userId });
    const learnt = (await a.request('GET', '/v1/preferences/learning')).json();
    expect(learnt.interests).toEqual({ kayaking: 2 });

    const kayaker = await member(h, { intents: ['friends'], interests: ['kayaking'] });
    const people = (await a.request('GET', '/v1/discovery?limit=50')).json().people as {
      id: string;
      reasons: string[];
    }[];
    expect(people.find((p) => p.id === kayaker.userId)?.reasons).toContain(
      'Similar to people you liked',
    );

    expect((await a.request('DELETE', '/v1/preferences/learning')).json()).toEqual({
      enabled: true,
      interests: {},
    });
    expect((await a.request('PUT', '/v1/preferences/learning', { enabled: false })).json()).toEqual(
      { enabled: false, interests: {} },
    );
  });
});

describe('nearby discovery', () => {
  it('needs the viewer to share a location', async () => {
    const a = await member(h);
    const res = await a.request('GET', '/v1/discovery?mode=nearby');
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('location_needed');
  });

  it('shows nearby people with a distance band and hides people who hid their location', async () => {
    const a = await member(h, { intents: ['friends'] });
    const near = await member(h, { intents: ['friends'] });
    const hidden = await member(h, { intents: ['friends'] });
    const far = await member(h, { intents: ['friends'] });
    await a.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpuv' });
    await near.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpuy' });
    await hidden.request('PUT', '/v1/location', { mode: 'hidden' });
    await far.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcvwr' });
    const people = (await a.request('GET', '/v1/discovery?mode=nearby&limit=50')).json().people as {
      id: string;
      distance: string;
    }[];
    const ids = people.map((p) => p.id);
    expect(ids).toContain(near.userId);
    expect(ids).not.toContain(hidden.userId);
    expect(ids).not.toContain(far.userId);
    expect(people.find((p) => p.id === near.userId)?.distance).toBe('nearby');
    expect(await discover(a, 'anywhere')).toContain(hidden.userId);
  });
});

describe('likes and matches', () => {
  it('creates a conversation only when both people like each other', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    expect((await a.request('POST', '/v1/likes', { userId: b.userId })).json()).toEqual({
      matched: false,
    });
    const second = (await b.request('POST', '/v1/likes', { userId: a.userId })).json();
    expect(second.matched).toBe(true);
    expect(second.conversationId).toMatch(/[0-9a-f-]{36}/);
  });

  it('refuses likes that ignore eligibility, even through the API directly', async () => {
    const a = await member(h, { intents: ['friends'] });
    const b = await member(h, { intents: ['hookups'] });
    expect((await a.request('POST', '/v1/likes', { userId: b.userId })).statusCode).toBe(404);
  });

  it('refuses likes to blocked people and removes earlier likes on block', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    await b.request('POST', '/v1/blocks', { userId: a.userId });
    expect((await b.request('POST', '/v1/blocks', { userId: a.userId })).statusCode).toBe(204);
    expect((await a.request('POST', '/v1/likes', { userId: b.userId })).statusCode).toBe(404);
    await b.request('DELETE', `/v1/blocks/${a.userId}`);
    // The like made before the block was removed, so B liking A now does not match instantly.
    expect((await b.request('POST', '/v1/likes', { userId: a.userId })).json()).toEqual({
      matched: false,
    });
  });
});

describe('blocking', () => {
  it('closes an open conversation between the two people', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    await b.request('POST', '/v1/likes', { userId: a.userId });
    await a.request('POST', '/v1/blocks', { userId: b.userId });
    const { openConversationBetween } = await import('../relations.js');
    expect(await openConversationBetween(h.deps.db, a.userId, b.userId)).toBeNull();
  });

  it('accepts unknown IDs without revealing whether the account exists', async () => {
    const a = await member(h);
    const res = await a.request('POST', '/v1/blocks', {
      userId: '00000000-0000-4000-8000-000000000000',
    });
    expect(res.statusCode).toBe(204);
  });

  it('lists blocked people for the blocker only', async () => {
    const a = await member(h, { nickname: 'Blocker' });
    const b = await member(h, { nickname: 'Blocked' });
    await a.request('POST', '/v1/blocks', { userId: b.userId });
    expect(
      (await a.request('GET', '/v1/blocks'))
        .json()
        .blocks.map((x: { nickname: string }) => x.nickname),
    ).toEqual(['Blocked']);
    expect((await b.request('GET', '/v1/blocks')).json().blocks).toEqual([]);
  });
});
