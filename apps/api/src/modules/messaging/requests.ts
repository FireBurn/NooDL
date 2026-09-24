import { chatRequestSchema, uuidSchema } from '@noodl/shared';
import { and, count, desc, eq, gt, inArray, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  chatRequests,
  contactPreferences,
  media,
  messages,
  conversations,
  users,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { assertSwitchedOn } from '../../lib/features.js';
import { DAY_MS } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { requireAuth } from '../../plugins/auth.js';
import { checkSummaries } from '../account/routes.js';
import { areMutuallyEligible } from '../discovery/routes.js';
import { assertProfileVisible } from '../profiles/routes.js';
import { shapeProfile } from '../profiles/view.js';
import { openConversationBetween, viewerRelation } from '../relations.js';
import { ensureConversation } from './conversations.js';
import { assertMayContact } from '../safety/restrictions.js';

/** Requests without an answer lapse after this long. A decline looks the same as a lapse to the sender. */
export const REQUEST_LIFETIME_MS = 14 * DAY_MS;
export const MAX_REQUESTS_PER_DAY = 20;
/** Accounts younger than a week may send fewer requests, which slows down throwaway spam accounts. */
export const NEW_ACCOUNT_PERIOD_MS = 7 * DAY_MS;
export const NEW_ACCOUNT_REQUESTS_PER_DAY = 5;

export function chatRequestRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.post('/v1/chat-requests', async (request, reply) => {
    const auth = requireAuth(request);
    const body = parse(chatRequestSchema, request.body);
    const now = deps.clock();
    assertSwitchedOn(deps.config, 'chat_requests');
    await assertMayContact(db, auth.userId, now);
    if (body.recipientId === auth.userId)
      throw errors.badRequest('self', 'You cannot send yourself a request.');
    await assertProfileVisible(deps, body.recipientId, auth.userId);
    if (!(await areMutuallyEligible(db, auth.userId, body.recipientId, now)))
      throw errors.notFound();

    const [prefs] = await db
      .select()
      .from(contactPreferences)
      .where(eq(contactPreferences.userId, body.recipientId));
    if (!prefs || prefs.firstContact === 'matches_only') {
      throw errors.forbidden(
        'requests_closed',
        'This person only chats with matches. Like their profile instead.',
      );
    }
    if (prefs.firstContact === 'verified_only') {
      const checks = await checkSummaries(db, auth.userId, now);
      if (checks.find((c) => c.check === 'photo')?.state !== 'passed') {
        throw errors.forbidden(
          'photo_check_required',
          'This person accepts requests only from people whose profile photos NooDL has confirmed.',
        );
      }
    }
    if (prefs.requireFacePhotoForRequests && !body.facePhotoId) {
      throw errors.validation({
        facePhotoId: 'This person asks for a face photo with new chat requests',
      });
    }
    if (body.facePhotoId) {
      const [photo] = await db
        .select()
        .from(media)
        .where(
          and(
            eq(media.id, body.facePhotoId),
            eq(media.ownerId, auth.userId),
            eq(media.purpose, 'request_face'),
          ),
        );
      if (!photo || photo.status === 'removed' || photo.status === 'rejected') {
        throw errors.validation({ facePhotoId: 'Upload a face photo for this request' });
      }
    }
    if (await openConversationBetween(db, auth.userId, body.recipientId)) {
      throw errors.conflict(
        'already_chatting',
        'You already have a conversation with this person.',
      );
    }
    const since = new Date(now.getTime() - DAY_MS);
    const [sent] = await db
      .select({ n: count() })
      .from(chatRequests)
      .where(and(eq(chatRequests.senderId, auth.userId), gt(chatRequests.createdAt, since)));
    const [sender] = await db
      .select({ createdAt: users.createdAt })
      .from(users)
      .where(eq(users.id, auth.userId));
    const newAccount = sender
      ? now.getTime() - sender.createdAt.getTime() < NEW_ACCOUNT_PERIOD_MS
      : true;
    if ((sent?.n ?? 0) >= (newAccount ? NEW_ACCOUNT_REQUESTS_PER_DAY : MAX_REQUESTS_PER_DAY)) {
      throw errors.conflict(
        'request_limit',
        'You have sent a lot of requests today. Try again tomorrow.',
      );
    }
    const pendingCutoff = new Date(now.getTime() - REQUEST_LIFETIME_MS);
    const existing = await db
      .select({ id: chatRequests.id })
      .from(chatRequests)
      .where(
        and(
          eq(chatRequests.status, 'pending'),
          gt(chatRequests.createdAt, pendingCutoff),
          or(
            and(
              eq(chatRequests.senderId, auth.userId),
              eq(chatRequests.recipientId, body.recipientId),
            ),
            and(
              eq(chatRequests.senderId, body.recipientId),
              eq(chatRequests.recipientId, auth.userId),
            ),
          ),
        ),
      );
    if (existing.length > 0)
      throw errors.conflict('request_exists', 'There is already a request between you.');

    const [row] = await db
      .insert(chatRequests)
      .values({
        senderId: auth.userId,
        recipientId: body.recipientId,
        message: body.message,
        facePhotoId: body.facePhotoId ?? null,
        createdAt: now,
      })
      .returning({ id: chatRequests.id });
    deps.events.publish(body.recipientId, { type: 'request' });
    await deps.notifier.notify(body.recipientId, 'request');
    return reply.code(201).send({ id: row?.id, status: 'pending' });
  });

  app.get('/v1/chat-requests/incoming', async (request) => {
    const auth = requireAuth(request);
    const now = deps.clock();
    const rows = await db
      .select({ request: chatRequests, photoStatus: media.status })
      .from(chatRequests)
      .leftJoin(media, eq(media.id, chatRequests.facePhotoId))
      .where(
        and(
          eq(chatRequests.recipientId, auth.userId),
          eq(chatRequests.status, 'pending'),
          gt(chatRequests.createdAt, new Date(now.getTime() - REQUEST_LIFETIME_MS)),
        ),
      )
      .orderBy(desc(chatRequests.createdAt));
    const out = [];
    for (const { request: r, photoStatus } of rows) {
      try {
        await assertProfileVisible(deps, r.senderId, auth.userId);
      } catch {
        continue;
      }
      const relation = await viewerRelation(db, r.senderId, auth.userId);
      out.push({
        id: r.id,
        message: r.message,
        createdAt: r.createdAt,
        sender: await shapeProfile(db, r.senderId, auth.userId, relation, now),
        facePhoto: r.facePhotoId
          ? photoStatus === 'ready'
            ? { id: r.facePhotoId, status: 'available' as const }
            : { status: 'being_checked' as const }
          : null,
      });
    }
    return { requests: out };
  });

  app.get('/v1/chat-requests/outgoing', async (request) => {
    const auth = requireAuth(request);
    const now = deps.clock();
    const rows = await db
      .select()
      .from(chatRequests)
      .where(
        and(
          eq(chatRequests.senderId, auth.userId),
          inArray(chatRequests.status, ['pending', 'declined']),
          gt(chatRequests.createdAt, new Date(now.getTime() - REQUEST_LIFETIME_MS)),
        ),
      )
      .orderBy(desc(chatRequests.createdAt));
    // Declined requests are reported as pending until they lapse, so a decline is never announced.
    return {
      requests: rows.map((r) => ({
        id: r.id,
        recipientId: r.recipientId,
        message: r.message,
        createdAt: r.createdAt,
        status: 'pending',
      })),
    };
  });

  const respond = (decision: 'accept' | 'decline') =>
    app.post(`/v1/chat-requests/:id/${decision}`, async (request) => {
      const auth = requireAuth(request);
      const { id } = parse(z.object({ id: uuidSchema }), request.params);
      const now = deps.clock();
      const [updated] = await db
        .update(chatRequests)
        .set({ status: decision === 'accept' ? 'accepted' : 'declined', respondedAt: now })
        .where(
          and(
            eq(chatRequests.id, id),
            eq(chatRequests.recipientId, auth.userId),
            eq(chatRequests.status, 'pending'),
            gt(chatRequests.createdAt, new Date(now.getTime() - REQUEST_LIFETIME_MS)),
          ),
        )
        .returning();
      if (!updated) throw errors.notFound('This request is no longer available.');
      if (decision === 'decline') return { status: 'declined' };
      const conversationId = await ensureConversation(
        db,
        updated.senderId,
        updated.recipientId,
        'request',
      );
      await db.insert(messages).values({
        conversationId,
        senderId: updated.senderId,
        kind: 'text',
        body: updated.message,
        createdAt: updated.createdAt,
      });
      await db
        .update(conversations)
        .set({ lastMessageAt: now })
        .where(eq(conversations.id, conversationId));
      return { status: 'accepted', conversationId };
    });
  respond('accept');
  respond('decline');

  app.delete('/v1/chat-requests/:id', async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const [updated] = await db
      .update(chatRequests)
      .set({ status: 'withdrawn', respondedAt: deps.clock() })
      .where(
        and(
          eq(chatRequests.id, id),
          eq(chatRequests.senderId, auth.userId),
          inArray(chatRequests.status, ['pending', 'declined']),
        ),
      )
      .returning({ id: chatRequests.id });
    if (!updated) throw errors.notFound();
    return reply.code(204).send();
  });
}
