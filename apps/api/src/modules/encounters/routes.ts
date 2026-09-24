import {
  ENCOUNTER_STAGES,
  isNonSexualContext,
  uuidSchema,
  type EncounterStage,
} from '@noodl/shared';
import { and, count, eq, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import { encounterStages, messages, privateFeedback, profiles, reports } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { parse } from '../../lib/validate.js';
import { requireAuth } from '../../plugins/auth.js';
import { audit, requireStaff, staffGuard } from '../staff/auth.js';
import { membershipFor } from '../messaging/routes.js';

/** Each person must have sent at least this many messages before the chat counts as a real two-way exchange. */
export const CHATTED_MIN_MESSAGES_EACH = 3;

type StageRow = typeof encounterStages.$inferSelect;
const CONFIRMABLE = ['met', 'hooked_up'] as const;

async function messagesFrom(
  db: Database,
  conversationId: string,
  senderId: string,
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.senderId, senderId),
        eq(messages.delivery, 'delivered'),
        isNull(messages.removedAt),
      ),
    );
  return row?.n ?? 0;
}

async function chattedUnlocked(
  db: Database,
  conversationId: string,
  a: string,
  b: string,
): Promise<boolean> {
  const [fromA, fromB] = await Promise.all([
    messagesFrom(db, conversationId, a),
    messagesFrom(db, conversationId, b),
  ]);
  return fromA >= CHATTED_MIN_MESSAGES_EACH && fromB >= CHATTED_MIN_MESSAGES_EACH;
}

function side(row: StageRow, userId: string): 'a' | 'b' {
  return row.userA === userId ? 'a' : 'b';
}

function isMutual(row: StageRow | undefined): boolean {
  return Boolean(row?.aConfirmedAt && row.bConfirmedAt);
}

async function stageRow(
  db: Database,
  conversationId: string,
  stage: EncounterStage,
  userA: string,
  userB: string,
): Promise<StageRow> {
  await db
    .insert(encounterStages)
    .values({ conversationId, stage, userA, userB })
    .onConflictDoNothing();
  const [row] = await db
    .select()
    .from(encounterStages)
    .where(
      and(eq(encounterStages.conversationId, conversationId), eq(encounterStages.stage, stage)),
    );
  if (!row) throw new Error('Stage row missing after insert');
  return row;
}

const feedbackSchema = z.object({
  respectfulCommunication: z.enum(['yes', 'mixed', 'no']),
  identityConsistent: z.enum(['yes', 'unsure', 'no']).optional(),
  photosAccurate: z.enum(['yes', 'unsure', 'no']).optional(),
  note: z.string().trim().max(500).optional(),
});

export function encounterRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  /**
   * Each person sees only their own answers. Whether feedback is open tells
   * them the stage is mutual, which both people have then confirmed anyway;
   * it never distinguishes a decline from no answer.
   */
  app.get('/v1/conversations/:id/stages', async (request) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const m = await membershipFor(db, id, auth.userId);
    const rows = await db
      .select()
      .from(encounterStages)
      .where(eq(encounterStages.conversationId, id));
    const given = await db
      .select({ stageId: privateFeedback.stageId })
      .from(privateFeedback)
      .where(eq(privateFeedback.authorId, auth.userId));
    const chatted = await chattedUnlocked(db, id, m.conversation.userA, m.conversation.userB);
    const [mine, theirs] = await Promise.all([
      db
        .select({ intents: profiles.intents })
        .from(profiles)
        .where(eq(profiles.userId, auth.userId)),
      db.select({ intents: profiles.intents }).from(profiles).where(eq(profiles.userId, m.otherId)),
    ]);
    const nonSexual = isNonSexualContext(mine[0]?.intents ?? [], theirs[0]?.intents ?? []);
    return {
      stages: ENCOUNTER_STAGES.filter((s) => !(s === 'hooked_up' && nonSexual)).map((stage) => {
        const row = rows.find((r) => r.stage === stage);
        const mySide = row ? side(row, auth.userId) : null;
        const myAnswer =
          stage === 'chatted'
            ? null
            : row && mySide
              ? row[`${mySide}ConfirmedAt`]
                ? 'confirmed'
                : row[`${mySide}DeclinedAt`]
                  ? 'declined'
                  : 'none'
              : 'none';
        const open = stage === 'chatted' ? chatted : isMutual(row);
        return {
          stage,
          myAnswer,
          feedbackOpen: open,
          feedbackGiven: row ? given.some((g) => g.stageId === row.id) : false,
        };
      }),
    };
  });

  for (const action of ['confirm', 'decline'] as const) {
    app.post(`/v1/conversations/:id/stages/:stage/${action}`, async (request) => {
      const auth = requireAuth(request);
      const { id, stage } = parse(
        z.object({ id: uuidSchema, stage: z.enum(CONFIRMABLE) }),
        request.params,
      );
      const m = await membershipFor(db, id, auth.userId);
      if (stage === 'hooked_up') {
        const [mine, theirs] = await Promise.all([
          db
            .select({ intents: profiles.intents })
            .from(profiles)
            .where(eq(profiles.userId, auth.userId)),
          db
            .select({ intents: profiles.intents })
            .from(profiles)
            .where(eq(profiles.userId, m.otherId)),
        ]);
        if (isNonSexualContext(mine[0]?.intents ?? [], theirs[0]?.intents ?? [])) {
          throw errors.conflict(
            'non_sexual_context',
            'This option is not available for friendship or chat connections.',
          );
        }
      }
      const row = await stageRow(db, id, stage, m.conversation.userA, m.conversation.userB);
      const s = side(row, auth.userId);
      const now = deps.clock();
      const update =
        action === 'confirm'
          ? s === 'a'
            ? { aConfirmedAt: now, aDeclinedAt: null }
            : { bConfirmedAt: now, bDeclinedAt: null }
          : s === 'a'
            ? { aDeclinedAt: now, aConfirmedAt: null }
            : { bDeclinedAt: now, bConfirmedAt: null };
      await db.update(encounterStages).set(update).where(eq(encounterStages.id, row.id));
      return { stage, myAnswer: action === 'confirm' ? 'confirmed' : 'declined' };
    });
  }

  /** Withdraw a confirmation. Feedback already given stays with trust and safety; no new feedback can be added. */
  app.delete('/v1/conversations/:id/stages/:stage/confirm', async (request) => {
    const auth = requireAuth(request);
    const { id, stage } = parse(
      z.object({ id: uuidSchema, stage: z.enum(CONFIRMABLE) }),
      request.params,
    );
    const m = await membershipFor(db, id, auth.userId);
    const row = await stageRow(db, id, stage, m.conversation.userA, m.conversation.userB);
    const s = side(row, auth.userId);
    await db
      .update(encounterStages)
      .set(s === 'a' ? { aConfirmedAt: null } : { bConfirmedAt: null })
      .where(eq(encounterStages.id, row.id));
    return { stage, myAnswer: 'none' };
  });

  app.post('/v1/conversations/:id/stages/:stage/feedback', async (request, reply) => {
    const auth = requireAuth(request);
    const { id, stage } = parse(
      z.object({ id: uuidSchema, stage: z.enum(ENCOUNTER_STAGES) }),
      request.params,
    );
    const body = parse(feedbackSchema, request.body);
    const m = await membershipFor(db, id, auth.userId);
    const row = await stageRow(db, id, stage, m.conversation.userA, m.conversation.userB);
    const unlocked =
      stage === 'chatted' ? await chattedUnlocked(db, id, row.userA, row.userB) : isMutual(row);
    if (!unlocked) {
      throw errors.forbidden(
        'feedback_locked',
        stage === 'chatted'
          ? 'Feedback opens after you have both had a proper conversation.'
          : 'Feedback opens only when you have both confirmed this.',
      );
    }
    // Photo and identity questions apply only once people have met in person. Nothing about sex is ever asked.
    const accepted = {
      respectfulCommunication: body.respectfulCommunication,
      identityConsistent: stage === 'met' ? (body.identityConsistent ?? null) : null,
      photosAccurate: stage === 'met' ? (body.photosAccurate ?? null) : null,
      note: body.note ?? null,
    };
    const inserted = await db
      .insert(privateFeedback)
      .values({ stageId: row.id, authorId: auth.userId, subjectId: m.otherId, ...accepted })
      .onConflictDoNothing()
      .returning({ id: privateFeedback.id });
    if (inserted.length === 0)
      throw errors.conflict('feedback_given', 'You have already given feedback for this.');
    return reply.code(201).send({ status: 'received' });
  });

  /** Aggregates only, for moderators judging a case. No author identities. */
  app.get(
    '/staff/v1/users/:id/feedback',
    { preHandler: staffGuard(deps, ['moderator', 'senior_moderator']), config: { access: 'none' } },
    async (request) => {
      const s = requireStaff(request);
      const { id } = parse(z.object({ id: uuidSchema }), request.params);
      const rows = await db.select().from(privateFeedback).where(eq(privateFeedback.subjectId, id));
      // Feedback from someone in a report dispute with this person, in either direction, is counted separately.
      const disputes = await db
        .select({ reporterId: reports.reporterId, subjectId: reports.subjectId })
        .from(reports)
        .where(or(eq(reports.subjectId, id), eq(reports.reporterId, id)));
      const disputed = new Set(
        disputes
          .flatMap((d) => [d.reporterId, d.subjectId])
          .filter((x): x is string => Boolean(x) && x !== id),
      );
      // Reciprocal all-positive feedback between the same two people is a sign of review trading.
      const given = await db.select().from(privateFeedback).where(eq(privateFeedback.authorId, id));
      const allYes = (r: (typeof rows)[number]) =>
        r.respectfulCommunication === 'yes' &&
        r.photosAccurate !== 'no' &&
        r.identityConsistent !== 'no';
      const reciprocalPositive = rows.filter(
        (r) => allYes(r) && given.some((g) => g.subjectId === r.authorId && allYes(g)),
      ).length;
      const tally = (field: 'respectfulCommunication' | 'identityConsistent' | 'photosAccurate') =>
        rows.reduce<Record<string, number>>((acc, r) => {
          const v = r[field];
          if (v) acc[v] = (acc[v] ?? 0) + 1;
          return acc;
        }, {});
      await audit(db, s.staffId, 'read_feedback_summary', 'user', id);
      return {
        total: rows.length,
        respectfulCommunication: tally('respectfulCommunication'),
        identityConsistent: tally('identityConsistent'),
        photosAccurate: tally('photosAccurate'),
        notes: rows.filter((r) => r.note).map((r) => ({ note: r.note, createdAt: r.createdAt })),
        fromPeopleInDisputes: rows.filter((r) => disputed.has(r.authorId)).length,
        reciprocalPositive,
      };
    },
  );
}
