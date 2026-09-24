import { healthServicesFor, uuidSchema } from '@noodl/shared';
import { randomInt } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  conversationMembers,
  conversations,
  encounterStages,
  healthNudges,
  jobs,
  nudgeSends,
  users,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { featureEnabled } from '../../lib/features.js';
import { DAY_MS, HOUR_MS } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { requireAuth, type AuthContext } from '../../plugins/auth.js';

export const NUDGE_TEXT =
  'Someone you connected with on NooDL suggests you consider a sexual health check. This does not mean you have an infection, and it does not say who sent it. Testing is free and confidential at the services below.';
const SENDER_INTERVAL_MS = 30 * DAY_MS;
const RECIPIENT_INTERVAL_MS = 14 * DAY_MS;
const MIN_DELAY_MS = 12 * HOUR_MS;
const MAX_DELAY_MS = 72 * HOUR_MS;

/** Delivers due nudges. Run by the worker. The job payload holds only the recipient. */
export async function deliverDueNudges(deps: Deps): Promise<number> {
  const now = deps.clock();
  const due = await deps.db
    .select()
    .from(jobs)
    .where(and(eq(jobs.kind, 'health_nudge'), isNull(jobs.completedAt), lte(jobs.runAt, now)));
  let delivered = 0;
  for (const job of due) {
    const recipientId = String(job.payload.recipientId ?? '');
    const [recent] = recipientId
      ? await deps.db
          .select({ id: healthNudges.id })
          .from(healthNudges)
          .where(
            and(
              eq(healthNudges.recipientId, recipientId),
              gt(healthNudges.createdAt, new Date(now.getTime() - RECIPIENT_INTERVAL_MS)),
            ),
          )
          .limit(1)
      : [];
    const [recipient] = recipientId
      ? await deps.db.select({ status: users.status }).from(users).where(eq(users.id, recipientId))
      : [];
    // One nudge per fortnight at most, so repeated nudges cannot be used to harass.
    if (recipient?.status === 'active' && !recent) {
      await deps.db.insert(healthNudges).values({ recipientId, createdAt: now });
      await deps.notifier.notify(recipientId, 'private_message');
      delivered += 1;
    }
    await deps.db.update(jobs).set({ completedAt: now, payload: {} }).where(eq(jobs.id, job.id));
  }
  return delivered;
}

export function nudgeRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;
  const assertAvailable = (auth: AuthContext) => {
    if (!featureEnabled(deps.config, auth.country, auth.platform, 'exposure_notifications')) {
      throw errors.unavailable('not_available_here', 'This is not available yet.');
    }
  };

  /** Conversations whose other person may be nudged: a mutually confirmed meeting or hookup. */
  async function eligibleOthers(userId: string, conversationIds: string[]): Promise<string[]> {
    const rows = await db
      .select({ conversation: conversations, stage: encounterStages })
      .from(conversations)
      .innerJoin(
        conversationMembers,
        and(
          eq(conversationMembers.conversationId, conversations.id),
          eq(conversationMembers.userId, userId),
        ),
      )
      .innerJoin(encounterStages, eq(encounterStages.conversationId, conversations.id))
      .where(
        and(
          inArray(conversations.id, conversationIds),
          inArray(encounterStages.stage, ['met', 'hooked_up']),
        ),
      );
    const others = new Set<string>();
    for (const { conversation, stage } of rows) {
      if (stage.aConfirmedAt && stage.bConfirmedAt)
        others.add(conversation.userA === userId ? conversation.userB : conversation.userA);
    }
    return [...others];
  }

  app.post('/v1/health/nudges', async (request, reply) => {
    const auth = requireAuth(request);
    assertAvailable(auth);
    const { conversationIds } = parse(
      z.object({ conversationIds: z.array(uuidSchema).min(1).max(20) }),
      request.body,
    );
    const now = deps.clock();
    const [last] = await db
      .select({ createdAt: nudgeSends.createdAt })
      .from(nudgeSends)
      .where(
        and(
          eq(nudgeSends.senderId, auth.userId),
          gt(nudgeSends.createdAt, new Date(now.getTime() - SENDER_INTERVAL_MS)),
        ),
      )
      .limit(1);
    if (last) throw errors.conflict('recently_sent', 'You can send these once every 30 days.');
    const recipients = await eligibleOthers(auth.userId, conversationIds);
    if (recipients.length === 0)
      throw errors.validation({ conversationIds: 'Choose people you have both confirmed meeting' });
    await db.insert(nudgeSends).values({ senderId: auth.userId, createdAt: now });
    for (const recipientId of recipients) {
      // Random delay per recipient so the timing cannot point to a particular person or encounter.
      const runAt = new Date(now.getTime() + randomInt(MIN_DELAY_MS, MAX_DELAY_MS));
      await db.insert(jobs).values({ kind: 'health_nudge', payload: { recipientId }, runAt });
    }
    // The count is not returned, so the sender learns nothing about who was eligible.
    return reply.code(202).send({ status: 'scheduled' });
  });

  app.get('/v1/health/nudges', async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select()
      .from(healthNudges)
      .where(eq(healthNudges.recipientId, auth.userId))
      .orderBy(desc(healthNudges.createdAt));
    await db
      .update(healthNudges)
      .set({ readAt: deps.clock() })
      .where(and(eq(healthNudges.recipientId, auth.userId), isNull(healthNudges.readAt)));
    return {
      nudges: rows.map((r) => ({
        id: r.id,
        receivedOn: r.createdAt.toISOString().slice(0, 10),
        text: NUDGE_TEXT,
      })),
      services: healthServicesFor(auth.country),
    };
  });

  app.delete('/v1/health/nudges/:id', async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    await db
      .delete(healthNudges)
      .where(and(eq(healthNudges.id, id), eq(healthNudges.recipientId, auth.userId)));
    return reply.code(204).send();
  });
}
