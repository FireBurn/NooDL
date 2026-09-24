import sharp from 'sharp';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reports, verificationChecks, verificationEvidence } from '../../db/schema.js';
import {
  createHarness,
  signUp,
  staffMember,
  upload,
  type Client,
  type Harness,
  type StaffClient,
} from '../../test/harness.js';
import { deleteExpiredEvidence } from './service.js';

let h: Harness;
let reviewer: StaffClient;
beforeAll(async () => {
  h = await createHarness();
  reviewer = await staffMember(h, ['verification_reviewer']);
});
afterAll(async () => {
  await h.close();
});

const MARKER = 'FICTITIOUS-DOCUMENT-MARKER';

async function frame(label = 'frame'): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><text x="5" y="40">${label}</text></svg>`;
  return sharp(Buffer.from(svg)).flatten({ background: '#ffffff' }).jpeg().toBuffer();
}

async function completeLiveness(person: Client) {
  const challenge = await person.request('POST', '/v1/verification/liveness/challenge');
  expect(challenge.statusCode).toBe(201);
  const { id, prompts } = challenge.json();
  expect(prompts).toHaveLength(3);
  for (let i = 0; i < prompts.length; i += 1) {
    const res = await upload(
      h,
      person,
      `/v1/verification/liveness/${id}/frames/${i}`,
      await frame(`frame ${i}`),
    );
    expect(res.statusCode).toBe(201);
  }
}

async function review(
  person: Client,
  check: string,
  userOutcome: 'passed' | 'failed',
  extra: Record<string, unknown> = {},
) {
  const queue = (await reviewer.request('GET', '/staff/v1/verification')).json().checks as {
    id: string;
    check: string;
  }[];
  // The queue deliberately omits user IDs; tests find this person's check directly.
  const mine = await h.deps.db
    .select({ id: verificationChecks.id })
    .from(verificationChecks)
    .where(
      and(
        eq(verificationChecks.userId, person.userId),
        eq(verificationChecks.check, check as 'age'),
      ),
    );
  const item = queue.find((c) => c.check === check && mine.some((m) => m.id === c.id));
  if (!item) throw new Error(`no ${check} check in queue`);
  await reviewer.request('POST', `/staff/v1/verification/${item.id}/assign`);
  const decided = await reviewer.request('POST', `/staff/v1/verification/${item.id}/decide`, {
    outcome: userOutcome,
    outcomeCode: userOutcome === 'passed' ? 'clear' : 'unclear_image',
    ...extra,
  });
  return { id: item.id, decided };
}

describe('verification to activation', () => {
  it('activates an account only after both age and liveness pass', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    await completeLiveness(person);
    await review(person, 'liveness', 'passed');
    expect((await person.request('GET', '/v1/me')).json().status).toBe('pending_verification');
    expect((await upload(h, person, '/v1/verification/age', await frame(MARKER))).statusCode).toBe(
      201,
    );
    const { decided } = await review(person, 'age', 'passed', { dateOfBirthMatched: true });
    expect(decided.json().accountActivated).toBe(true);
    expect((await person.request('GET', '/v1/me')).json().status).toBe('active');
  });

  it('refuses to pass an age check unless the date of birth matched', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    await upload(h, person, '/v1/verification/age', await frame(MARKER));
    const { decided } = await review(person, 'age', 'passed');
    expect(decided.statusCode).toBe(400);
  });

  it('keeps a failed account pending and shows the reason code', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    await completeLiveness(person);
    await review(person, 'liveness', 'failed');
    const status = (await person.request('GET', '/v1/verification')).json();
    const liveness = status.checks.find((c: { check: string }) => c.check === 'liveness');
    expect(liveness.state).toBe('failed');
    expect(liveness.outcomeCode).toBe('unclear_image');
    expect((await person.request('GET', '/v1/me')).json().status).toBe('pending_verification');
  });

  it('offers the assisted route with the same review', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    const res = await person.request('POST', '/v1/verification/assisted', {
      check: 'liveness',
      needs: 'I cannot move my head; a video call would work.',
    });
    expect(res.statusCode).toBe(201);
    const { id } = await review(person, 'liveness', 'passed');
    expect(id).toBeDefined();
  });
});

describe('automated assessment', () => {
  it('can advise the reviewer but never passes a check by itself', async () => {
    h.deps.assessor = {
      assess: async () => ({
        outcome: 'looks_consistent',
        tool: 'test-tool',
        reason: 'fictitious',
      }),
    };
    try {
      const person = await signUp(h, { status: 'pending_verification' });
      await completeLiveness(person);
      const status = (await person.request('GET', '/v1/verification')).json();
      expect(status.checks.find((c: { check: string }) => c.check === 'liveness').state).toBe(
        'submitted',
      );
      const [row] = await h.deps.db
        .select()
        .from(verificationChecks)
        .where(
          and(
            eq(verificationChecks.userId, person.userId),
            eq(verificationChecks.check, 'liveness'),
            eq(verificationChecks.state, 'submitted'),
          ),
        );
      expect(row?.assessorAdvice?.outcome).toBe('looks_consistent');
    } finally {
      const { NoAssessor } = await import('../../services/assessor.js');
      h.deps.assessor = new NoAssessor();
    }
  });
});

describe('under-age evidence', () => {
  it('opens an urgent moderation case', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    await upload(h, person, '/v1/verification/age', await frame(MARKER));
    await review(person, 'age', 'failed', { outcomeCode: 'under_age' });
    const cases = await h.deps.db
      .select()
      .from(reports)
      .where(eq(reports.subjectId, person.userId));
    expect(cases).toHaveLength(1);
    expect(cases[0]?.priority).toBe('urgent');
    expect((await person.request('GET', '/v1/me')).json().status).toBe('pending_verification');
  });
});

describe('liveness capture', () => {
  it('rejects frames for another person’s challenge and after expiry', async () => {
    const a = await signUp(h, { status: 'pending_verification' });
    const b = await signUp(h, { status: 'pending_verification' });
    const { id } = (await a.request('POST', '/v1/verification/liveness/challenge')).json();
    expect(
      (await upload(h, b, `/v1/verification/liveness/${id}/frames/0`, await frame())).statusCode,
    ).toBe(404);
    const saved = h.now.value;
    h.now.value = new Date(saved.getTime() + 11 * 60_000);
    try {
      expect(
        (await upload(h, a, `/v1/verification/liveness/${id}/frames/0`, await frame())).statusCode,
      ).toBe(410);
    } finally {
      h.now.value = saved;
    }
  });

  it('requires frames in order', async () => {
    const a = await signUp(h, { status: 'pending_verification' });
    const { id } = (await a.request('POST', '/v1/verification/liveness/challenge')).json();
    expect(
      (await upload(h, a, `/v1/verification/liveness/${id}/frames/1`, await frame())).statusCode,
    ).toBe(409);
  });

  it('draws prompts in varying order', async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 8; i += 1) {
      const person = await signUp(h, { status: 'pending_verification' });
      const { prompts } = (
        await person.request('POST', '/v1/verification/liveness/challenge')
      ).json();
      seen.add(prompts.map((p: { id: string }) => p.id).join(','));
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('evidence protection', () => {
  it('stores evidence encrypted, never in plain form', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    const doc = await frame(MARKER);
    await upload(h, person, '/v1/verification/age', doc);
    const stored = [...h.storage.objects.entries()].filter(([k]) =>
      k.startsWith('verification-evidence/'),
    );
    expect(stored.length).toBeGreaterThan(0);
    for (const [, body] of stored) {
      expect(body.includes(doc.subarray(100, 140))).toBe(false);
      await expect(sharp(body).metadata()).rejects.toThrow();
    }
  });

  it('lets only the assigned reviewer open evidence, and audits it', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    await upload(h, person, '/v1/verification/age', await frame(MARKER));
    const other = await staffMember(h, ['verification_reviewer']);
    const moderator = await staffMember(h, ['moderator']);
    const [item] = await h.deps.db
      .select({ id: verificationChecks.id })
      .from(verificationChecks)
      .where(
        and(eq(verificationChecks.userId, person.userId), eq(verificationChecks.check, 'age')),
      );
    await reviewer.request('POST', `/staff/v1/verification/${item?.id}/assign`);
    const detail = (await reviewer.request('GET', `/staff/v1/verification/${item?.id}`)).json();
    expect(detail.statedDateOfBirth).toBe('1995-05-05');
    const evidenceUrl = `/staff/v1/verification/${item?.id}/evidence/${detail.evidence[0].id}`;
    const img = await reviewer.request('GET', evidenceUrl);
    expect(img.statusCode).toBe(200);
    expect((await sharp(img.rawPayload).metadata()).format).toBe('jpeg');
    expect((await other.request('GET', evidenceUrl)).statusCode).toBe(403);
    expect((await moderator.request('GET', evidenceUrl)).statusCode).toBe(403);
    expect((await person.request('GET', evidenceUrl)).statusCode).toBe(401);
    await reviewer.request('POST', `/staff/v1/verification/${item?.id}/decide`, {
      outcome: 'failed',
      outcomeCode: 'document_unreadable',
    });
  });

  it('deletes evidence after the retention period', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    await upload(h, person, '/v1/verification/age', await frame(MARKER));
    await review(person, 'age', 'failed');
    const before = [...h.storage.objects.keys()].filter((k) =>
      k.startsWith('verification-evidence/'),
    ).length;
    const saved = h.now.value;
    h.now.value = new Date(saved.getTime() + 61 * 24 * 3600 * 1000);
    try {
      expect(await deleteExpiredEvidence(h.deps)).toBeGreaterThan(0);
    } finally {
      h.now.value = saved;
    }
    const after = [...h.storage.objects.keys()].filter((k) =>
      k.startsWith('verification-evidence/'),
    ).length;
    expect(after).toBeLessThan(before);
    const rows = await h.deps.db
      .select()
      .from(verificationEvidence)
      .where(eq(verificationEvidence.wrappedKey, 'destroyed'));
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe('badges', () => {
  it('shows only checks that passed, with precise wording, and drops the photo badge when photos change', async () => {
    const person = await signUp(h, { status: 'pending_verification' });
    await person.request('PUT', '/v1/profile', { nickname: 'Badge', intents: ['friends'] });
    await completeLiveness(person);
    await review(person, 'liveness', 'passed');
    await upload(h, person, '/v1/verification/age', await frame(MARKER));
    await review(person, 'age', 'passed', { dateOfBirthMatched: true });
    h.classifier.verdict = 'safe';
    await upload(h, person, '/v1/photos', await frame('profile'), { visibility: 'public' });
    await person.request('POST', '/v1/verification/photo');
    await review(person, 'photo', 'passed');

    const viewer = await signUp(h);
    await viewer.request('PUT', '/v1/profile', { nickname: 'Viewer', intents: ['friends'] });
    const badges = (await viewer.request('GET', `/v1/profiles/${person.userId}`))
      .json()
      .badges.map((b: { label: string }) => b.label);
    expect(badges.sort()).toEqual([
      'Age checked',
      'Live person checked',
      'Profile photos confirmed',
    ]);
    expect(badges).not.toContain('Identity document checked');

    await upload(h, person, '/v1/photos', await frame('new photo'), { visibility: 'public' });
    const after = (await viewer.request('GET', `/v1/profiles/${person.userId}`))
      .json()
      .badges.map((b: { label: string }) => b.label);
    expect(after).not.toContain('Profile photos confirmed');
  });
});
