import {
  isNonSexualContext,
  reportRequestSchema,
  sharedIntents,
  URGENT_REPORT_CATEGORIES,
  uuidSchema,
} from '@noodl/shared';
import { and, count, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  appeals,
  conversationMembers,
  conversations,
  messages,
  profiles,
  reports,
  sanctions,
  users,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { DAY_MS } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { requireAuth } from '../../plugins/auth.js';
import { orderedPair } from '../relations.js';

/**
 * Evidence copied into a report is kept for this long after the report is
 * closed. Provisional until the retention policy is approved (docs/DATA_MAP.md).
 */
export const REPORT_EVIDENCE_RETENTION_MS = 180 * DAY_MS;
const MAX_REPORTS_PER_DAY = 20;
export const RETALIATION_WINDOW_MS = 30 * DAY_MS;

const USER_FACING_STATUS = {
  open: 'received',
  in_review: 'being_reviewed',
  actioned: 'closed',
  dismissed: 'closed',
} as const;

export function reportRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  // Reports are available to every signed-in account, whatever its state, and do not depend on a match or conversation.
  app.post('/v1/reports', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    const body = parse(reportRequestSchema, request.body);
    if (body.subjectId === auth.userId)
      throw errors.badRequest('self', 'You cannot report yourself.');
    const now = deps.clock();
    const [recent] = await db
      .select({ n: count() })
      .from(reports)
      .where(
        and(
          eq(reports.reporterId, auth.userId),
          gt(reports.createdAt, new Date(now.getTime() - DAY_MS)),
        ),
      );
    if ((recent?.n ?? 0) >= MAX_REPORTS_PER_DAY) {
      throw errors.conflict(
        'report_limit',
        'You have made a lot of reports today. If you are in danger, contact the emergency services.',
      );
    }
    const [subject] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, body.subjectId));
    // Same response for unknown accounts, so reporting cannot be used to test whether an account exists.
    if (!subject) return reply.code(202).send({ status: 'received' });

    let evidence: typeof reports.$inferInsert.evidence = { messages: [] };
    if (body.messageIds && body.messageIds.length > 0) {
      const [userA, userB] = orderedPair(auth.userId, body.subjectId);
      // Only messages from a conversation between the reporter and the subject can be attached.
      const rows = await db
        .select({ message: messages })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .innerJoin(
          conversationMembers,
          and(
            eq(conversationMembers.conversationId, conversations.id),
            eq(conversationMembers.userId, auth.userId),
          ),
        )
        .where(
          and(
            inArray(messages.id, body.messageIds),
            eq(conversations.userA, userA),
            eq(conversations.userB, userB),
          ),
        );
      evidence = {
        messages: rows.map(({ message: m }) => ({
          id: m.id,
          senderId: m.senderId,
          kind: m.kind,
          body: m.body,
          mediaId: m.mediaId,
          createdAt: m.createdAt.toISOString(),
        })),
      };
    }
    const [reporterProfile, subjectProfile] = await Promise.all([
      db
        .select({ intents: profiles.intents })
        .from(profiles)
        .where(eq(profiles.userId, auth.userId)),
      db
        .select({ intents: profiles.intents })
        .from(profiles)
        .where(eq(profiles.userId, body.subjectId)),
    ]);
    const a = reporterProfile[0]?.intents ?? [];
    const b = subjectProfile[0]?.intents ?? [];
    const urgent = URGENT_REPORT_CATEGORIES.includes(body.category);
    // A report made soon after the reporter was themselves reported by the same person is flagged for the moderator, never discarded.
    const [counterReport] = await db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.reporterId, body.subjectId),
          eq(reports.subjectId, auth.userId),
          gt(reports.createdAt, new Date(now.getTime() - RETALIATION_WINDOW_MS)),
        ),
      )
      .limit(1);
    await db.insert(reports).values({
      reporterId: auth.userId,
      subjectId: body.subjectId,
      category: body.category,
      details: body.details ?? null,
      evidence,
      context: {
        sharedIntents: sharedIntents(a, b),
        nonSexualContext: isNonSexualContext(a, b),
        possibleRetaliation: Boolean(counterReport),
      },
      // A sexual approach in a friendship-only connection is never deprioritised.
      priority: urgent ? 'urgent' : 'normal',
    });
    return reply.code(202).send({ status: 'received' });
  });

  app.get('/v1/reports', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select({
        id: reports.id,
        category: reports.category,
        status: reports.status,
        createdAt: reports.createdAt,
      })
      .from(reports)
      .where(eq(reports.reporterId, auth.userId))
      .orderBy(desc(reports.createdAt));
    return { reports: rows.map((r) => ({ ...r, status: USER_FACING_STATUS[r.status] })) };
  });

  /** Moderation decisions about the signed-in person. Never names a reporter. */
  app.get('/v1/account/notices', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select({ sanction: sanctions, appeal: appeals })
      .from(sanctions)
      .leftJoin(appeals, eq(appeals.sanctionId, sanctions.id))
      .where(eq(sanctions.subjectId, auth.userId))
      .orderBy(desc(sanctions.createdAt));
    return {
      notices: rows.map(({ sanction, appeal }) => ({
        id: sanction.id,
        kind: sanction.kind,
        notice: sanction.notice,
        createdAt: sanction.createdAt,
        expiresAt: sanction.expiresAt,
        reversed: sanction.reversedAt !== null,
        appeal: appeal ? { status: appeal.status, createdAt: appeal.createdAt } : null,
      })),
    };
  });

  app.post(
    '/v1/appeals',
    { config: { access: 'account', rateLimit: { max: 5, timeWindow: DAY_MS } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const body = parse(
        z.object({ sanctionId: uuidSchema, statement: z.string().trim().min(10).max(3000) }),
        request.body,
      );
      const [sanction] = await db
        .select()
        .from(sanctions)
        .where(
          and(
            eq(sanctions.id, body.sanctionId),
            eq(sanctions.subjectId, auth.userId),
            isNull(sanctions.reversedAt),
          ),
        );
      if (!sanction) throw errors.notFound();
      const existing = await db
        .select({ id: appeals.id })
        .from(appeals)
        .where(eq(appeals.sanctionId, sanction.id));
      if (existing.length > 0)
        throw errors.conflict('already_appealed', 'You have already appealed this decision.');
      const [row] = await db
        .insert(appeals)
        .values({ sanctionId: sanction.id, userId: auth.userId, statement: body.statement })
        .returning({ id: appeals.id });
      return reply.code(201).send({ id: row?.id, status: 'open' });
    },
  );
}
