import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { locations, users } from '../../db/schema.js';
import { createHarness, member, signUp, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

describe('profile editing', () => {
  it('requires a nickname and at least one intent on creation', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    const res = await person.request('PUT', '/v1/profile', {
      bio: { value: 'hi', visibility: 'public' },
    });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().error.fields).sort()).toEqual(['intents', 'nickname']);
  });

  it('lets people set up their profile before verification is complete', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    const res = await person.request('PUT', '/v1/profile', {
      nickname: 'Sam',
      intents: ['friends'],
    });
    expect(res.statusCode).toBe(200);
    expect((await person.request('GET', '/v1/profile')).json().profile.nickname).toBe('Sam');
  });

  it('changes intent without losing other details', async () => {
    const person = await member(h, { bio: { value: 'Tea and walks', visibility: 'public' } });
    await person.request('PUT', '/v1/profile', { intents: ['friends'] });
    const own = (await person.request('GET', '/v1/profile')).json().profile;
    expect(own.intents).toEqual(['friends']);
    expect(own.fields.bio.value).toBe('Tea and walks');
  });

  it('rejects an age range below 18', async () => {
    const person = await member(h);
    const res = await person.request('PUT', '/v1/preferences/match', {
      interestedInGenders: [],
      preferredAgeMin: 16,
      preferredAgeMax: 30,
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('field visibility', () => {
  it('shows each field only to the people its owner chose', async () => {
    const owner = await member(h, {
      bio: { value: 'Matches only bio', visibility: 'matches' },
      interests: ['secret gardening'],
      interestsVisibility: 'private',
    });
    await owner.request('PUT', '/v1/profile', {
      pronouns: { value: 'they/them', visibility: 'chosen' },
    });
    const viewer = await member(h);
    const chosen = await member(h);
    await owner.request('PUT', `/v1/profile/chosen-viewers/${chosen.userId}`);

    const seenByViewer = (await viewer.request('GET', `/v1/profiles/${owner.userId}`)).json();
    expect(seenByViewer.fields.bio).toBeUndefined();
    expect(seenByViewer.fields.interests).toBeUndefined();
    expect(seenByViewer.fields.pronouns).toBeUndefined();
    expect(JSON.stringify(seenByViewer)).not.toContain('secret gardening');
    expect(JSON.stringify(seenByViewer)).not.toContain('Matches only bio');

    const seenByChosen = (await chosen.request('GET', `/v1/profiles/${owner.userId}`)).json();
    expect(seenByChosen.fields.pronouns).toBe('they/them');
    expect(seenByChosen.fields.bio).toBeUndefined();
  });

  it('shows matches-only fields once people have matched', async () => {
    const a = await member(h, { bio: { value: 'For matches', visibility: 'matches' } });
    const b = await member(h);
    await b.request('POST', '/v1/likes', { userId: a.userId });
    const like = await a.request('POST', '/v1/likes', { userId: b.userId });
    expect(like.json().matched).toBe(true);
    expect((await b.request('GET', `/v1/profiles/${a.userId}`)).json().fields.bio).toBe(
      'For matches',
    );
  });

  it('never returns the date of birth, email or exact location', async () => {
    const owner = await member(h);
    await owner.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpuvpk44' });
    const viewer = await member(h);
    await viewer.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpuvpk45' });
    const body = (await viewer.request('GET', `/v1/profiles/${owner.userId}`)).body;
    expect(body).not.toContain('1995-05-05');
    expect(body).not.toContain('@example.test');
    expect(body).not.toContain('gcpuv');
    expect(JSON.parse(body).age).toBe(31);
    expect(JSON.parse(body).distance).toBe('nearby');
  });
});

describe('preview as others', () => {
  it('shows exactly what each audience would see', async () => {
    const a = await member(h, { bio: { value: 'matches only text', visibility: 'matches' } });
    const everyone = (await a.request('GET', '/v1/profile/preview?as=everyone')).json();
    const matches = (await a.request('GET', '/v1/profile/preview?as=matches')).json();
    expect(everyone.fields.bio).toBeUndefined();
    expect(matches.fields.bio).toBe('matches only text');
  });
});

describe('location', () => {
  it('stores only a coarse cell even when given a precise one', async () => {
    const person = await member(h);
    const res = await person.request('PUT', '/v1/location', {
      mode: 'nearby',
      geohash: 'gcpuvpk44kp',
    });
    expect(res.json().cell).toBe('gcpuv');
    const [row] = await h.deps.db
      .select()
      .from(locations)
      .where(eq(locations.userId, person.userId));
    expect(row?.cell).toBe('gcpuv');
  });

  it('limits how often the cell can change, but always allows hiding', async () => {
    const person = await member(h);
    await person.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpuv' });
    const moved = await person.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpvj' });
    expect(moved.statusCode).toBe(409);
    const hidden = await person.request('PUT', '/v1/location', { mode: 'hidden' });
    expect(hidden.statusCode).toBe(200);
    const [row] = await h.deps.db
      .select()
      .from(locations)
      .where(eq(locations.userId, person.userId));
    expect(row?.cell).toBeNull();
  });

  it('rejects malformed geohashes', async () => {
    const person = await member(h);
    expect(
      (await person.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpua' }))
        .statusCode,
    ).toBe(400);
  });
});

describe('profile access', () => {
  it('hides profiles of accounts that are not active', async () => {
    const owner = await member(h);
    const viewer = await member(h);
    await h.deps.db.update(users).set({ status: 'suspended' }).where(eq(users.id, owner.userId));
    expect((await viewer.request('GET', `/v1/profiles/${owner.userId}`)).statusCode).toBe(404);
  });

  it('hides undiscoverable profiles from people without a conversation', async () => {
    const owner = await member(h);
    const viewer = await member(h);
    await owner.request('PUT', '/v1/profile/discoverable', { discoverable: false });
    expect((await viewer.request('GET', `/v1/profiles/${owner.userId}`)).statusCode).toBe(404);
  });
});
