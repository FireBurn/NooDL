import {
  uuidSchema,
  VERIFICATION_CHECKS,
  BADGE_DESCRIPTIONS,
  type VerificationCheck,
} from '@noodl/shared';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import {
  media,
  reports,
  users,
  verificationChallenges,
  verificationChecks,
  verificationEvidence,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { DAY_MS } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { requireAuth, type AuthContext } from '../../plugins/auth.js';
import { decryptObject } from '../../services/keys.js';
import { checkSummaries } from '../account/routes.js';
import { processImage } from '../media/process.js';
import { readUpload } from '../media/routes.js';
import { audit, requireStaff, staffGuard } from '../staff/auth.js';
import {
  activateIfReady,
  CHALLENGE_TTL_MS,
  CHECK_VALIDITY_MS,
  drawPrompts,
  EVIDENCE_RETENTION_MS,
  LIVENESS_PROMPTS,
  storeEvidence,
} from './service.js';

const REVIEWERS = ['verification_reviewer'] as const;
const OPEN_STATES = ['submitted', 'in_review'] as const;

function assertMayVerify(auth: AuthContext): void {
  if (!['pending_verification', 'active'].includes(auth.status)) {
    throw errors.forbidden(
      `account_${auth.status}`,
      'Verification is not available for your account at the moment.',
    );
  }
}

async function openCheck(db: Database, userId: string, check: VerificationCheck) {
  const [row] = await db
    .select()
    .from(verificationChecks)
    .where(
      and(
        eq(verificationChecks.userId, userId),
        eq(verificationChecks.check, check),
        inArray(verificationChecks.state, [...OPEN_STATES]),
      ),
    );
  return row ?? null;
}

/** The liveness attempt started by the latest challenge and not yet submitted. */
async function unfinishedLiveness(db: Database, userId: string) {
  const [row] = await db
    .select()
    .from(verificationChecks)
    .where(
      and(
        eq(verificationChecks.userId, userId),
        eq(verificationChecks.check, 'liveness'),
        eq(verificationChecks.state, 'not_started'),
      ),
    )
    .orderBy(desc(verificationChecks.submittedAt))
    .limit(1);
  return row ?? null;
}

async function assertNoOpenCheck(db: Database, userId: string, check: VerificationCheck) {
  if (await openCheck(db, userId, check)) {
    throw errors.conflict('check_in_progress', 'This check is already waiting for review.');
  }
}

export function verificationRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.get('/v1/verification', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const checks = await checkSummaries(db, auth.userId, deps.clock());
    const rows = await db
      .select({
        check: verificationChecks.check,
        outcomeCode: verificationChecks.outcomeCode,
        method: verificationChecks.method,
        state: verificationChecks.state,
      })
      .from(verificationChecks)
      .where(eq(verificationChecks.userId, auth.userId))
      .orderBy(desc(verificationChecks.submittedAt));
    return {
      checks: checks.map((c) => {
        const latest = rows.find((r) => r.check === c.check);
        return {
          ...c,
          description: BADGE_DESCRIPTIONS[c.check],
          outcomeCode: c.state === 'failed' ? (latest?.outcomeCode ?? null) : null,
          method: latest?.method ?? null,
        };
      }),
      // Honest status for people using the prototype.
      notice:
        'Checks are reviewed by a person at NooDL. This process is still being assessed and is not yet used for real accounts.',
    };
  });

  app.post(
    '/v1/verification/liveness/challenge',
    { config: { access: 'account', rateLimit: { max: 10, timeWindow: DAY_MS } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      assertMayVerify(auth);
      await assertNoOpenCheck(db, auth.userId, 'liveness');
      // A new challenge discards any unfinished attempt and its frames.
      const stale = await unfinishedLiveness(db, auth.userId);
      const now = deps.clock();
      if (stale) {
        await db
          .update(verificationChecks)
          .set({ state: 'withdrawn', decidedAt: now })
          .where(eq(verificationChecks.id, stale.id));
        await db
          .update(verificationEvidence)
          .set({ deleteAfter: now })
          .where(eq(verificationEvidence.checkId, stale.id));
      }
      await db
        .insert(verificationChecks)
        .values({ userId: auth.userId, check: 'liveness', state: 'not_started', submittedAt: now });
      const prompts = drawPrompts();
      const [row] = await db
        .insert(verificationChallenges)
        .values({
          userId: auth.userId,
          prompts,
          expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
        })
        .returning({ id: verificationChallenges.id, expiresAt: verificationChallenges.expiresAt });
      return reply.code(201).send({
        id: row?.id,
        expiresAt: row?.expiresAt,
        prompts: prompts.map((id) => {
          const prompt = LIVENESS_PROMPTS.find((p) => p.id === id);
          return { id, text: prompt?.text, alternative: prompt?.alternative };
        }),
      });
    },
  );

  /**
   * One frame per prompt, in order. The challenge is consumed on the final
   * frame, creating the liveness check for human review.
   */
  app.post(
    '/v1/verification/liveness/:challengeId/frames/:index',
    { config: { access: 'account' } },
    async (request, reply) => {
      const auth = requireAuth(request);
      assertMayVerify(auth);
      const params = parse(
        z.object({ challengeId: uuidSchema, index: z.coerce.number().int().min(0).max(5) }),
        request.params,
      );
      const now = deps.clock();
      const [challenge] = await db
        .select()
        .from(verificationChallenges)
        .where(
          and(
            eq(verificationChallenges.id, params.challengeId),
            eq(verificationChallenges.userId, auth.userId),
            isNull(verificationChallenges.usedAt),
          ),
        );
      if (!challenge) throw errors.notFound('This check has expired. Start again.');
      if (challenge.expiresAt <= now)
        throw errors.gone('challenge_expired', 'This check has expired. Start again.');
      if (params.index >= challenge.prompts.length)
        throw errors.validation({ index: 'Unexpected frame' });

      const check = await unfinishedLiveness(db, auth.userId);
      if (!check) throw errors.notFound('This check has expired. Start again.');
      const existingFrames = await db
        .select({ id: verificationEvidence.id })
        .from(verificationEvidence)
        .where(eq(verificationEvidence.checkId, check.id));
      if (existingFrames.length !== params.index)
        throw errors.conflict('frame_order', 'Frames must be sent in order. Start again.');
      const { file } = await readUpload(request);
      const image = await processImage(file, { name: 'none', classify: async () => 'unknown' });
      await storeEvidence(deps, check.id, 'liveness_frame', image.body, now);
      const complete = params.index + 1 === challenge.prompts.length;
      if (complete) {
        await db
          .update(verificationChallenges)
          .set({ usedAt: now })
          .where(eq(verificationChallenges.id, challenge.id));
        // The assessor sees only the final frame here; its advice is stored for the reviewer and changes nothing.
        const advice = await deps.assessor.assess('liveness', [image.body]);
        await db
          .update(verificationChecks)
          .set({ state: 'submitted', submittedAt: now, assessorAdvice: advice })
          .where(eq(verificationChecks.id, check.id));
      }
      return reply
        .code(201)
        .send({ received: params.index + 1, of: challenge.prompts.length, submitted: complete });
    },
  );

  app.post(
    '/v1/verification/age',
    { config: { access: 'account', rateLimit: { max: 5, timeWindow: DAY_MS } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      assertMayVerify(auth);
      await assertNoOpenCheck(db, auth.userId, 'age');
      const { file, fields } = await readUpload(request);
      const image = await processImage(file, { name: 'none', classify: async () => 'unknown' });
      const now = deps.clock();
      const alsoIdentity = fields.identity === 'true';
      const [check] = await db
        .insert(verificationChecks)
        .values({ userId: auth.userId, check: 'age', submittedAt: now })
        .returning();
      if (!check) throw new Error('Age check insert returned no row');
      await storeEvidence(deps, check.id, 'document_front', image.body, now);
      await db
        .update(verificationChecks)
        .set({ assessorAdvice: await deps.assessor.assess('age', [image.body]) })
        .where(eq(verificationChecks.id, check.id));
      if (alsoIdentity && !(await openCheck(db, auth.userId, 'identity'))) {
        const [identity] = await db
          .insert(verificationChecks)
          .values({ userId: auth.userId, check: 'identity', submittedAt: now })
          .returning();
        if (identity) await storeEvidence(deps, identity.id, 'document_front', image.body, now);
      }
      return reply.code(201).send({ status: 'submitted' });
    },
  );

  app.post('/v1/verification/photo', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    assertMayVerify(auth);
    await assertNoOpenCheck(db, auth.userId, 'photo');
    const checks = await checkSummaries(db, auth.userId, deps.clock());
    if (checks.find((c) => c.check === 'liveness')?.state !== 'passed') {
      throw errors.conflict('liveness_needed', 'Complete the live face check first.');
    }
    const photos = await db
      .select({ id: media.id })
      .from(media)
      .where(
        and(
          eq(media.ownerId, auth.userId),
          eq(media.purpose, 'profile'),
          eq(media.status, 'ready'),
        ),
      );
    if (photos.length === 0)
      throw errors.conflict('photos_needed', 'Add at least one profile photo first.');
    await db
      .insert(verificationChecks)
      .values({ userId: auth.userId, check: 'photo', submittedAt: deps.clock() });
    return reply.code(201).send({ status: 'submitted' });
  });

  /** Assisted route for anyone who cannot complete the standard capture. Same assurance, reviewed by a person. */
  app.post(
    '/v1/verification/assisted',
    { config: { access: 'account', rateLimit: { max: 3, timeWindow: DAY_MS } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      assertMayVerify(auth);
      const body = parse(
        z.object({ check: z.enum(['liveness', 'age']), needs: z.string().trim().min(5).max(1000) }),
        request.body,
      );
      await assertNoOpenCheck(db, auth.userId, body.check);
      await db.insert(verificationChecks).values({
        userId: auth.userId,
        check: body.check,
        method: 'assisted',
        assistanceNote: body.needs,
        submittedAt: deps.clock(),
      });
      return reply.code(201).send({ status: 'submitted' });
    },
  );

  app.delete(
    '/v1/verification/:check',
    { config: { access: 'account' } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { check } = parse(z.object({ check: z.enum(VERIFICATION_CHECKS) }), request.params);
      const open = await openCheck(db, auth.userId, check);
      if (!open) throw errors.notFound();
      const now = deps.clock();
      await db
        .update(verificationChecks)
        .set({ state: 'withdrawn', decidedAt: now, assistanceNote: null })
        .where(eq(verificationChecks.id, open.id));
      // Withdrawn evidence is deleted by the next retention run.
      await db
        .update(verificationEvidence)
        .set({ deleteAfter: now })
        .where(eq(verificationEvidence.checkId, open.id));
      return reply.code(204).send();
    },
  );

  // Staff review ----------------------------------------------------------------

  const reviewer = { preHandler: staffGuard(deps, REVIEWERS), config: { access: 'none' as const } };

  app.get('/staff/v1/verification', reviewer, async (request) => {
    const s = requireStaff(request);
    const rows = await db
      .select({
        id: verificationChecks.id,
        check: verificationChecks.check,
        state: verificationChecks.state,
        method: verificationChecks.method,
        submittedAt: verificationChecks.submittedAt,
        reviewerId: verificationChecks.reviewerId,
      })
      .from(verificationChecks)
      .where(inArray(verificationChecks.state, [...OPEN_STATES]))
      .orderBy(asc(verificationChecks.submittedAt))
      .limit(100);
    await audit(db, s.staffId, 'list_verification', 'verification', null);
    return { checks: rows };
  });

  app.post('/staff/v1/verification/:id/assign', reviewer, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const [row] = await db
      .update(verificationChecks)
      .set({ state: 'in_review', reviewerId: s.staffId })
      .where(
        and(eq(verificationChecks.id, id), inArray(verificationChecks.state, [...OPEN_STATES])),
      )
      .returning({ id: verificationChecks.id });
    if (!row) throw errors.notFound();
    await audit(db, s.staffId, 'assign_verification', 'verification', id);
    return { state: 'in_review' };
  });

  async function assignedCheck(id: string, staffId: string) {
    const [check] = await db.select().from(verificationChecks).where(eq(verificationChecks.id, id));
    if (!check) throw errors.notFound();
    if (check.reviewerId !== staffId || check.state !== 'in_review') {
      throw errors.forbidden('not_assigned', 'Assign this check to yourself first.');
    }
    return check;
  }

  app.get('/staff/v1/verification/:id', reviewer, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const check = await assignedCheck(id, s.staffId);
    const evidence = await db
      .select({
        id: verificationEvidence.id,
        kind: verificationEvidence.kind,
        deleted: verificationEvidence.deletedAt,
      })
      .from(verificationEvidence)
      .where(eq(verificationEvidence.checkId, id));
    let comparison: { livenessEvidence: string[]; profilePhotos: string[] } | null = null;
    if (check.check === 'photo') {
      const [liveness] = await db
        .select({ id: verificationChecks.id })
        .from(verificationChecks)
        .where(
          and(
            eq(verificationChecks.userId, check.userId),
            eq(verificationChecks.check, 'liveness'),
            eq(verificationChecks.state, 'passed'),
          ),
        )
        .orderBy(desc(verificationChecks.decidedAt))
        .limit(1);
      const frames = liveness
        ? await db
            .select({ id: verificationEvidence.id })
            .from(verificationEvidence)
            .where(
              and(
                eq(verificationEvidence.checkId, liveness.id),
                isNull(verificationEvidence.deletedAt),
              ),
            )
        : [];
      const photos = await db
        .select({ id: media.id })
        .from(media)
        .where(
          and(
            eq(media.ownerId, check.userId),
            eq(media.purpose, 'profile'),
            eq(media.status, 'ready'),
          ),
        );
      comparison = {
        livenessEvidence: frames.map((f) => f.id),
        profilePhotos: photos.map((p) => p.id),
      };
    }
    // Only an age check needs the stated date of birth, to compare with the document.
    const [user] =
      check.check === 'age'
        ? await db
            .select({ dateOfBirth: users.dateOfBirth })
            .from(users)
            .where(eq(users.id, check.userId))
        : [];
    await audit(db, s.staffId, 'read_verification', 'verification', id);
    return {
      id: check.id,
      check: check.check,
      method: check.method,
      assistanceNote: check.assistanceNote,
      assessorAdvice: check.assessorAdvice,
      statedDateOfBirth: user?.dateOfBirth ?? null,
      evidence: evidence.map((e) => ({ id: e.id, kind: e.kind, available: e.deleted === null })),
      comparison,
    };
  });

  app.get('/staff/v1/verification/:id/evidence/:evidenceId', reviewer, async (request, reply) => {
    const s = requireStaff(request);
    const { id, evidenceId } = parse(
      z.object({ id: uuidSchema, evidenceId: uuidSchema }),
      request.params,
    );
    const check = await assignedCheck(id, s.staffId);
    const [item] = await db
      .select()
      .from(verificationEvidence)
      .where(and(eq(verificationEvidence.id, evidenceId), isNull(verificationEvidence.deletedAt)));
    if (!item) throw errors.notFound();
    // Evidence belongs to this check, or (for photo checks) to the same person's liveness check.
    const [owner] = await db
      .select({ userId: verificationChecks.userId, check: verificationChecks.check })
      .from(verificationChecks)
      .where(eq(verificationChecks.id, item.checkId));
    const allowed =
      item.checkId === id ||
      (check.check === 'photo' && owner?.userId === check.userId && owner.check === 'liveness');
    if (!allowed) throw errors.notFound();
    const sealed = await deps.storage.get('verification-evidence', item.storageKey);
    if (!sealed) throw errors.notFound();
    const body = await decryptObject(deps.keys, sealed, item.wrappedKey, `evidence:${item.id}`);
    await audit(db, s.staffId, 'view_verification_evidence', 'verification', id, { evidenceId });
    return reply
      .header('content-type', item.mimeType)
      .header('cache-control', 'no-store')
      .send(body);
  });

  app.post('/staff/v1/verification/:id/decide', reviewer, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const body = parse(
      z.object({
        outcome: z.enum(['passed', 'failed']),
        outcomeCode: z.enum([
          'clear',
          'unclear_image',
          'prompts_not_followed',
          'document_unreadable',
          'dob_mismatch',
          'under_age',
          'face_mismatch',
          'suspected_fraud',
          'other',
        ]),
        dateOfBirthMatched: z.boolean().optional(),
      }),
      request.body,
    );
    const check = await assignedCheck(id, s.staffId);
    if (check.check === 'age' && body.outcome === 'passed' && body.dateOfBirthMatched !== true) {
      throw errors.validation({
        dateOfBirthMatched: 'An age check can pass only when the date of birth matches',
      });
    }
    const now = deps.clock();
    await db
      .update(verificationChecks)
      .set({
        state: body.outcome,
        decidedAt: now,
        outcomeCode: body.outcomeCode,
        dateOfBirthMatched: body.dateOfBirthMatched ?? null,
        expiresAt:
          body.outcome === 'passed'
            ? new Date(now.getTime() + CHECK_VALIDITY_MS[check.check])
            : null,
      })
      .where(eq(verificationChecks.id, id));
    await db
      .update(verificationEvidence)
      .set({ deleteAfter: new Date(now.getTime() + EVIDENCE_RETENTION_MS) })
      .where(and(eq(verificationEvidence.checkId, id), isNull(verificationEvidence.deletedAt)));
    if (body.outcomeCode === 'under_age') {
      // Possible under-18 use is escalated as an urgent case for a moderator to act on, not handled automatically.
      await db.insert(reports).values({
        reporterId: null,
        subjectId: check.userId,
        category: 'underage',
        details: 'Raised by verification review.',
        priority: 'urgent',
      });
      await audit(db, s.staffId, 'flag_under_age', 'user', check.userId);
    }
    const activated =
      body.outcome === 'passed' ? await activateIfReady(db, check.userId, now) : false;
    await audit(db, s.staffId, 'decide_verification', 'verification', id, {
      outcome: body.outcome,
      outcomeCode: body.outcomeCode,
    });
    return { state: body.outcome, accountActivated: activated };
  });
}
