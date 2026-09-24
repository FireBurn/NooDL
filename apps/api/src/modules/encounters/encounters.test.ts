import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { privateFeedback } from '../../db/schema.js';
import {
  createHarness,
  member,
  staffMember,
  type Client,
  type Harness,
} from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

async function pair(intents: string[] = ['dates', 'hookups']) {
  const a = await member(h, { intents });
  const b = await member(h, { intents });
  await a.request('POST', '/v1/likes', { userId: b.userId });
  const res = await b.request('POST', '/v1/likes', { userId: a.userId });
  return { a, b, id: res.json().conversationId as string };
}

async function chat(from: Client, id: string, n: number) {
  for (let i = 0; i < n; i += 1)
    await from.request('POST', `/v1/conversations/${id}/messages`, { body: `message ${i}` });
}

const feedback = {
  respectfulCommunication: 'yes',
  identityConsistent: 'yes',
  photosAccurate: 'no',
};

describe('chatted', () => {
  it('opens feedback only after a real two-way exchange', async () => {
    const { a, b, id } = await pair();
    await chat(a, id, 10);
    const oneSided = await a.request(
      'POST',
      `/v1/conversations/${id}/stages/chatted/feedback`,
      feedback,
    );
    expect(oneSided.statusCode).toBe(403);
    await chat(b, id, 3);
    expect(
      (await a.request('POST', `/v1/conversations/${id}/stages/chatted/feedback`, feedback))
        .statusCode,
    ).toBe(201);
  });
});

describe('met and hooked up', () => {
  it('a one-sided claim unlocks nothing', async () => {
    const { a, id } = await pair();
    await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    const res = await a.request('POST', `/v1/conversations/${id}/stages/met/feedback`, feedback);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('feedback_locked');
  });

  it('opens feedback when both confirm, once per person', async () => {
    const { a, b, id } = await pair();
    await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    await b.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    expect(
      (await a.request('POST', `/v1/conversations/${id}/stages/met/feedback`, feedback)).statusCode,
    ).toBe(201);
    expect(
      (await a.request('POST', `/v1/conversations/${id}/stages/met/feedback`, feedback)).statusCode,
    ).toBe(409);
  });

  it('never reveals the other person’s answer', async () => {
    const { a, b, id } = await pair();
    await b.request('POST', `/v1/conversations/${id}/stages/met/decline`);
    const declined = (await a.request('GET', `/v1/conversations/${id}/stages`)).json();
    const other = await pair();
    const silent = (await other.a.request('GET', `/v1/conversations/${other.id}/stages`)).json();
    expect(declined).toEqual(silent);
    expect(JSON.stringify(declined)).not.toContain('declined');
  });

  it('lets a person withdraw a confirmation, which closes feedback', async () => {
    const { a, b, id } = await pair();
    await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    await b.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    await b.request('DELETE', `/v1/conversations/${id}/stages/met/confirm`);
    expect(
      (await a.request('POST', `/v1/conversations/${id}/stages/met/feedback`, feedback)).statusCode,
    ).toBe(403);
  });

  it('keeps each stage separate', async () => {
    const { a, b, id } = await pair();
    await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    await b.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    expect(
      (await a.request('POST', `/v1/conversations/${id}/stages/hooked_up/feedback`, feedback))
        .statusCode,
    ).toBe(403);
  });

  it('offers no hookup stage in friendship or chat connections', async () => {
    const { a, id } = await pair(['friends']);
    const stages = (await a.request('GET', `/v1/conversations/${id}/stages`))
      .json()
      .stages.map((s: { stage: string }) => s.stage);
    expect(stages).toEqual(['chatted', 'met']);
    expect(
      (await a.request('POST', `/v1/conversations/${id}/stages/hooked_up/confirm`)).statusCode,
    ).toBe(409);
  });

  it('never asks about sex or appearance after a hookup', async () => {
    const { a, b, id } = await pair();
    await a.request('POST', `/v1/conversations/${id}/stages/hooked_up/confirm`);
    await b.request('POST', `/v1/conversations/${id}/stages/hooked_up/confirm`);
    await a.request('POST', `/v1/conversations/${id}/stages/hooked_up/feedback`, {
      ...feedback,
      note: 'fine',
    });
    const [row] = await h.deps.db
      .select()
      .from(privateFeedback)
      .where(eq(privateFeedback.authorId, a.userId));
    expect(row?.photosAccurate).toBeNull();
    expect(row?.identityConsistent).toBeNull();
  });

  it('cannot be used by people outside the conversation', async () => {
    const { id } = await pair();
    const outsider = await member(h);
    expect(
      (await outsider.request('POST', `/v1/conversations/${id}/stages/met/confirm`)).statusCode,
    ).toBe(404);
    expect((await outsider.request('GET', `/v1/conversations/${id}/stages`)).statusCode).toBe(404);
  });
});

describe('manipulation signals', () => {
  it('marks reciprocal all-positive feedback for moderators', async () => {
    const { a, b, id } = await pair();
    await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    await b.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    const good = {
      respectfulCommunication: 'yes',
      identityConsistent: 'yes',
      photosAccurate: 'yes',
    };
    await a.request('POST', `/v1/conversations/${id}/stages/met/feedback`, good);
    await b.request('POST', `/v1/conversations/${id}/stages/met/feedback`, good);
    const mod = await staffMember(h, ['moderator']);
    const summary = (await mod.request('GET', `/staff/v1/users/${b.userId}/feedback`)).json();
    expect(summary.reciprocalPositive).toBe(1);
    expect(summary.fromPeopleInDisputes).toBe(0);
  });
});

describe('privacy of feedback', () => {
  it('never appears in public profile responses and is shown to moderators only as aggregates', async () => {
    const { a, b, id } = await pair();
    await a.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    await b.request('POST', `/v1/conversations/${id}/stages/met/confirm`);
    await a.request('POST', `/v1/conversations/${id}/stages/met/feedback`, {
      ...feedback,
      note: 'looked different',
    });
    const viewer = await member(h, { intents: ['dates', 'hookups'] });
    const profile = await viewer.request('GET', `/v1/profiles/${b.userId}`);
    expect(profile.body).not.toContain('looked different');
    expect(profile.body).not.toMatch(/feedback|hooked_up|"met"/i);
    const mod = await staffMember(h, ['moderator']);
    const summary = (await mod.request('GET', `/staff/v1/users/${b.userId}/feedback`)).json();
    expect(summary.photosAccurate).toEqual({ no: 1 });
    expect(JSON.stringify(summary)).not.toContain(a.userId);
  });
});
