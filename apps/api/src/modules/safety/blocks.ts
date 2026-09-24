import { uuidSchema } from '@noodl/shared';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import {
  blocks,
  chatRequests,
  chosenViewers,
  conversations,
  likes,
  profiles,
  users,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { parse } from '../../lib/validate.js';
import { requireAuth } from '../../plugins/auth.js';
import { orderedPair } from '../relations.js';

/**
 * Applies every consequence of a block at once, so there is no window in
 * which the blocked person can still message, match or see the blocker.
 * Nothing tells the blocked person that it happened.
 */
export async function applyBlock(
  db: Database,
  blockerId: string,
  blockedId: string,
  now: Date,
): Promise<void> {
  const [userA, userB] = orderedPair(blockerId, blockedId);
  await db.transaction(async (tx) => {
    await tx.insert(blocks).values({ blockerId, blockedId }).onConflictDoNothing();
    await tx
      .update(conversations)
      .set({ closedAt: now })
      .where(
        and(
          eq(conversations.userA, userA),
          eq(conversations.userB, userB),
          isNull(conversations.closedAt),
        ),
      );
    await tx
      .update(chatRequests)
      .set({ status: 'withdrawn', respondedAt: now })
      .where(
        and(
          eq(chatRequests.status, 'pending'),
          or(
            and(eq(chatRequests.senderId, blockerId), eq(chatRequests.recipientId, blockedId)),
            and(eq(chatRequests.senderId, blockedId), eq(chatRequests.recipientId, blockerId)),
          ),
        ),
      );
    await tx
      .delete(likes)
      .where(
        or(
          and(eq(likes.fromUserId, blockerId), eq(likes.toUserId, blockedId)),
          and(eq(likes.fromUserId, blockedId), eq(likes.toUserId, blockerId)),
        ),
      );
    await tx
      .delete(chosenViewers)
      .where(
        or(
          and(eq(chosenViewers.ownerId, blockerId), eq(chosenViewers.viewerId, blockedId)),
          and(eq(chosenViewers.ownerId, blockedId), eq(chosenViewers.viewerId, blockerId)),
        ),
      );
  });
}

export function blockRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.post('/v1/blocks', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    const { userId } = parse(z.object({ userId: uuidSchema }), request.body);
    if (userId === auth.userId) throw errors.badRequest('self', 'You cannot block yourself.');
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
    // Blocking an unknown ID succeeds silently so the endpoint cannot be used to test whether accounts exist.
    if (target) await applyBlock(db, auth.userId, userId, deps.clock());
    return reply.code(204).send();
  });

  app.get('/v1/blocks', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select({
        userId: blocks.blockedId,
        nickname: profiles.nickname,
        blockedAt: blocks.createdAt,
      })
      .from(blocks)
      .leftJoin(profiles, eq(profiles.userId, blocks.blockedId))
      .where(eq(blocks.blockerId, auth.userId))
      .orderBy(desc(blocks.createdAt));
    return { blocks: rows };
  });

  /** Unblocking restores discovery only. Closed conversations and withdrawn requests stay closed. */
  app.delete('/v1/blocks/:userId', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    const { userId } = parse(z.object({ userId: uuidSchema }), request.params);
    await db
      .delete(blocks)
      .where(and(eq(blocks.blockerId, auth.userId), eq(blocks.blockedId, userId)));
    return reply.code(204).send();
  });
}
