import {
  decideImageDelivery,
  isNonSexualContext,
  sendMessageSchema,
  uuidSchema,
} from '@noodl/shared';
import { and, count, desc, eq, gt, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import {
  contactPreferences,
  conversationMembers,
  conversations,
  likes,
  media,
  messages,
  profiles,
  users,
} from '../../db/schema.js';
import type { Config } from '../../config.js';
import type { Deps } from '../../deps.js';
import { assertSwitchedOn, featureEnabled } from '../../lib/features.js';
import { errors } from '../../lib/errors.js';
import { parse } from '../../lib/validate.js';
import { requireAuth, type AuthContext } from '../../plugins/auth.js';
import { newStorageKey, processImage } from '../media/process.js';
import { readUpload } from '../media/routes.js';
import { isBlockedEitherWay } from '../relations.js';
import { assertMayContact } from '../safety/restrictions.js';

type ConversationRow = typeof conversations.$inferSelect;
type MemberRow = typeof conversationMembers.$inferSelect;

export interface Membership {
  conversation: ConversationRow;
  member: MemberRow;
  otherId: string;
}

/** Loads a conversation only if the caller is a member; otherwise 404, never 403. */
export async function membershipFor(
  db: Database,
  conversationId: string,
  userId: string,
): Promise<Membership> {
  const [row] = await db
    .select({ conversation: conversations, member: conversationMembers })
    .from(conversations)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, conversations.id),
        eq(conversationMembers.userId, userId),
      ),
    )
    .where(eq(conversations.id, conversationId));
  if (!row) throw errors.notFound();
  const otherId =
    row.conversation.userA === userId ? row.conversation.userB : row.conversation.userA;
  return { ...row, otherId };
}

/** A conversation can take new messages only while open and while neither person has blocked the other. */
async function assertCanSend(db: Database, m: Membership): Promise<void> {
  if (m.conversation.closedAt || (await isBlockedEitherWay(db, m.member.userId, m.otherId))) {
    throw errors.gone('conversation_closed', 'This conversation has ended.');
  }
  const [other] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.id, m.otherId));
  if (other?.status !== 'active')
    throw errors.gone('conversation_closed', 'This conversation has ended.');
}

async function intentsOf(db: Database, userId: string) {
  const [row] = await db
    .select({ intents: profiles.intents })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return row?.intents ?? [];
}

const MESSAGE_PAGE = 50;
const SEND_LIMIT = { max: 60, timeWindow: 60_000 };

interface MessageView {
  id: string;
  senderId: string;
  mine: boolean;
  createdAt: Date;
  kind: 'text' | 'image' | 'withheld';
  body?: string | null;
  mediaId?: string;
  /** Sender-side only: this image was not delivered to the other person. */
  notDelivered?: boolean;
  /** Recipient-side: an intimate image that this platform cannot show. */
  availableOnWeb?: boolean;
  /** Delivered with the recipient's consent; shown blurred until tapped. */
  intimate?: boolean;
  withheldReason?: string;
}

/** Shapes a message for one viewer. Held media never reaches the recipient in any form. */
export function viewMessage(
  row: typeof messages.$inferSelect,
  viewer: AuthContext,
  config: Config,
): MessageView {
  const mine = row.senderId === viewer.userId;
  const base = { id: row.id, senderId: row.senderId, mine, createdAt: row.createdAt };
  if (row.kind === 'text') {
    // Held text stays hidden from the recipient until they choose to reveal it.
    if (row.delivery === 'held' && !mine)
      return {
        ...base,
        kind: 'withheld',
        withheldReason: row.heldReason ?? 'possibly_explicit_text',
      };
    return {
      ...base,
      kind: 'text',
      body: row.body,
      ...(row.delivery === 'held' ? { notDelivered: true } : {}),
    };
  }
  if (row.delivery === 'held') {
    return mine
      ? {
          ...base,
          kind: 'image',
          ...(row.mediaId ? { mediaId: row.mediaId } : {}),
          notDelivered: true,
        }
      : { ...base, kind: 'withheld', withheldReason: row.heldReason ?? 'not_checked' };
  }
  if (
    !mine &&
    row.intimate &&
    !featureEnabled(config, viewer.country, viewer.platform, 'intimate_media')
  ) {
    return { ...base, kind: 'image', availableOnWeb: true };
  }
  // Intimate images are flagged so every client blurs them until the person taps to view.
  return {
    ...base,
    kind: 'image',
    ...(row.mediaId ? { mediaId: row.mediaId } : {}),
    ...(row.intimate ? { intimate: true } : {}),
  };
}

/**
 * Every message not removed by moderation is listed for both members;
 * `viewMessage` decides what each person sees of it.
 */
function notRemoved() {
  return isNull(messages.removedAt);
}

async function notifyUnlessMuted(
  deps: Deps,
  conversationId: string,
  recipientId: string,
): Promise<void> {
  const [member] = await deps.db
    .select({ muted: conversationMembers.muted })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, recipientId),
      ),
    );
  deps.events.publish(recipientId, { type: 'message', conversationId });
  if (member && !member.muted) await deps.notifier.notify(recipientId, 'message');
}

/** Coarse activity, shown only when both people have chosen to share it. */
export function activityBand(
  lastActiveAt: Date | null,
  now: Date,
): 'now' | 'today' | 'this_week' | null {
  if (!lastActiveAt) return null;
  const age = now.getTime() - lastActiveAt.getTime();
  if (age <= 10 * 60_000) return 'now';
  if (age <= 24 * 3_600_000) return 'today';
  if (age <= 7 * 24 * 3_600_000) return 'this_week';
  return null;
}

export function conversationRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, storage } = deps;

  app.get('/v1/conversations', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select({ conversation: conversations, member: conversationMembers })
      .from(conversationMembers)
      .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
      .where(and(eq(conversationMembers.userId, auth.userId), isNull(conversationMembers.hiddenAt)))
      .orderBy(desc(sql`coalesce(${conversations.lastMessageAt}, ${conversations.createdAt})`));
    const out = [];
    for (const { conversation, member } of rows) {
      const otherId = conversation.userA === auth.userId ? conversation.userB : conversation.userA;
      const [other] = await db
        .select({ nickname: profiles.nickname })
        .from(profiles)
        .where(eq(profiles.userId, otherId));
      const [last] = await db
        .select()
        .from(messages)
        .where(and(eq(messages.conversationId, conversation.id), notRemoved()))
        .orderBy(desc(messages.createdAt))
        .limit(1);
      const [unread] = await db
        .select({ n: count() })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversation.id),
            ne(messages.senderId, auth.userId),
            isNull(messages.removedAt),
            member.lastReadAt ? gt(messages.createdAt, member.lastReadAt) : sql`true`,
          ),
        );
      const blocked = await isBlockedEitherWay(db, auth.userId, otherId);
      const [shares] = await db
        .select({ mine: contactPreferences.showOnlineStatus })
        .from(contactPreferences)
        .where(eq(contactPreferences.userId, auth.userId));
      const [theirs] = await db
        .select({ show: contactPreferences.showOnlineStatus, lastActiveAt: users.lastActiveAt })
        .from(contactPreferences)
        .innerJoin(users, eq(users.id, contactPreferences.userId))
        .where(eq(contactPreferences.userId, otherId));
      const activity =
        shares?.mine && theirs?.show && conversation.closedAt === null && !blocked
          ? activityBand(theirs.lastActiveAt, deps.clock())
          : null;
      out.push({
        id: conversation.id,
        other: { id: otherId, nickname: other?.nickname ?? 'NooDL member' },
        open: conversation.closedAt === null && !blocked,
        muted: member.muted,
        intimateConsent: member.intimateConsentAt !== null,
        lastMessage: last ? viewMessage(last, auth, deps.config) : null,
        unread: unread?.n ?? 0,
        activity,
      });
    }
    return { conversations: out };
  });

  app.get('/v1/conversations/:id/messages', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const q = parse(z.object({ before: z.iso.datetime().optional() }), request.query);
    const m = await membershipFor(db, id, auth.userId);
    const rows = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, id),
          notRemoved(),
          q.before ? lt(messages.createdAt, new Date(q.before)) : sql`true`,
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(MESSAGE_PAGE);
    const [myPrefs, theirPrefs] = await Promise.all([
      db.select().from(contactPreferences).where(eq(contactPreferences.userId, auth.userId)),
      db.select().from(contactPreferences).where(eq(contactPreferences.userId, m.otherId)),
    ]);
    const [otherMember] = await db
      .select({ lastReadAt: conversationMembers.lastReadAt })
      .from(conversationMembers)
      .where(
        and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, m.otherId)),
      );
    // Read receipts are shown only when both people have them switched on.
    const receipts = Boolean(myPrefs[0]?.readReceipts && theirPrefs[0]?.readReceipts);
    return {
      messages: rows.reverse().map((r) => viewMessage(r, auth, deps.config)),
      otherReadUpTo: receipts ? (otherMember?.lastReadAt ?? null) : null,
      hasMore: rows.length === MESSAGE_PAGE,
    };
  });

  app.post(
    '/v1/conversations/:id/messages',
    { config: { rateLimit: SEND_LIMIT } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { id } = parse(z.object({ id: uuidSchema }), request.params);
      const body = parse(sendMessageSchema, request.body);
      const m = await membershipFor(db, id, auth.userId);
      await assertCanSend(db, m);
      await assertMayContact(db, auth.userId, deps.clock());
      const now = deps.clock();
      // Sexually explicit text is held unless the recipient allows it and the connection is not friendship-only.
      const verdict = await deps.textClassifier.classify(body.body);
      let hold = false;
      if (verdict === 'explicit') {
        const [prefs] = await db
          .select({ explicitText: contactPreferences.explicitText })
          .from(contactPreferences)
          .where(eq(contactPreferences.userId, m.otherId));
        const [mine, theirs] = await Promise.all([
          intentsOf(db, auth.userId),
          intentsOf(db, m.otherId),
        ]);
        hold = !prefs?.explicitText || isNonSexualContext(mine, theirs);
      }
      const [row] = await db
        .insert(messages)
        .values({
          conversationId: id,
          senderId: auth.userId,
          kind: 'text',
          body: body.body,
          clientId: body.clientId ?? null,
          createdAt: now,
          ...(hold ? { delivery: 'held' as const, heldReason: 'possibly_explicit_text' } : {}),
        })
        .onConflictDoNothing({ target: [messages.senderId, messages.clientId] })
        .returning();
      if (!row) {
        // A retry of a message already stored: return the original.
        const [original] = await db
          .select()
          .from(messages)
          .where(
            and(eq(messages.senderId, auth.userId), eq(messages.clientId, body.clientId ?? '')),
          );
        if (!original) throw errors.conflict('duplicate', 'That message was already sent.');
        return reply.code(200).send(viewMessage(original, auth, deps.config));
      }
      await db.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, id));
      if (row.delivery === 'delivered') await notifyUnlessMuted(deps, id, m.otherId);
      return reply.code(201).send(viewMessage(row, auth, deps.config));
    },
  );

  app.post(
    '/v1/conversations/:id/images',
    { config: { rateLimit: { max: 20, timeWindow: 60_000 } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { id } = parse(z.object({ id: uuidSchema }), request.params);
      const m = await membershipFor(db, id, auth.userId);
      await assertCanSend(db, m);
      await assertMayContact(db, auth.userId, deps.clock());
      assertSwitchedOn(deps.config, 'image_messages');
      const { file, fields } = await readUpload(request);
      const declaredExplicit = fields.explicit === 'true';
      if (
        declaredExplicit &&
        !featureEnabled(deps.config, auth.country, auth.platform, 'intimate_media')
      ) {
        throw errors.unavailable('not_available_here', 'Intimate images cannot be sent from here.');
      }
      const image = await processImage(file, deps.classifier);

      // Everything the decision needs is read fresh, after processing, so a consent withdrawal during upload still applies.
      const [prefs] = await db
        .select()
        .from(contactPreferences)
        .where(eq(contactPreferences.userId, m.otherId));
      const [otherMember] = await db
        .select()
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, id),
            eq(conversationMembers.userId, m.otherId),
          ),
        );
      const [recipient] = await db
        .select({ country: users.country })
        .from(users)
        .where(eq(users.id, m.otherId));
      const [myIntents, theirIntents] = await Promise.all([
        intentsOf(db, auth.userId),
        intentsOf(db, m.otherId),
      ]);
      const decision = decideImageDelivery({
        recipientPolicy: prefs?.images ?? 'none',
        conversationIntimateConsent: Boolean(otherMember?.intimateConsentAt),
        senderDeclaredExplicit: declaredExplicit,
        classifierVerdict: image.verdict,
        intimateFeatureEnabled: recipient
          ? featureEnabled(deps.config, recipient.country, 'web', 'intimate_media')
          : false,
        nonSexualContext: isNonSexualContext(myIntents, theirIntents),
      });
      if (decision.outcome === 'reject') {
        const messagesByReason = {
          recipient_accepts_no_images: 'This person does not accept images.',
          recipient_has_not_consented:
            'This person has not agreed to receive intimate images in this conversation.',
          not_available_here: 'Intimate images are not available for this conversation.',
        } as const;
        throw errors.forbidden(decision.reason, messagesByReason[decision.reason]);
      }
      const storageKey = newStorageKey(auth.userId);
      await storage.put('message-media', storageKey, image.body);
      const now = deps.clock();
      const [mediaRow] = await db
        .insert(media)
        .values({
          ownerId: auth.userId,
          purpose: 'message',
          storageKey,
          status: 'ready',
          mimeType: image.mimeType,
          width: image.width,
          height: image.height,
          declaredExplicit,
          classifierVerdict: image.verdict,
        })
        .returning({ id: media.id });
      const [row] = await db
        .insert(messages)
        .values({
          conversationId: id,
          senderId: auth.userId,
          kind: 'image',
          mediaId: mediaRow?.id ?? null,
          delivery: decision.outcome === 'deliver' ? 'delivered' : 'held',
          heldReason: decision.outcome === 'hold' ? decision.reason : null,
          intimate: decision.outcome === 'deliver' ? decision.intimate : false,
          createdAt: now,
        })
        .returning();
      await db.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, id));
      if (!row) throw new Error('Message insert returned no row');
      // Held images are never announced: the recipient learns of them only inside the conversation.
      if (row.delivery === 'delivered') await notifyUnlessMuted(deps, id, m.otherId);
      return reply.code(201).send(viewMessage(row, auth, deps.config));
    },
  );

  /** The recipient chooses to see a held text message. This applies to that message only. */
  app.post(
    '/v1/conversations/:id/messages/:messageId/reveal',
    { config: { access: 'account' } },
    async (request) => {
      const auth = requireAuth(request);
      const { id, messageId } = parse(
        z.object({ id: uuidSchema, messageId: uuidSchema }),
        request.params,
      );
      await membershipFor(db, id, auth.userId);
      const [row] = await db
        .update(messages)
        .set({ delivery: 'delivered', heldReason: null })
        .where(
          and(
            eq(messages.id, messageId),
            eq(messages.conversationId, id),
            eq(messages.kind, 'text'),
            eq(messages.delivery, 'held'),
            ne(messages.senderId, auth.userId),
          ),
        )
        .returning();
      if (!row) throw errors.notFound();
      return viewMessage(row, auth, deps.config);
    },
  );

  app.put('/v1/conversations/:id/intimate-consent', async (request) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { granted } = parse(z.object({ granted: z.boolean() }), request.body);
    const m = await membershipFor(db, id, auth.userId);
    if (granted) {
      // Opting in is possible only where the platform allows it (not iOS; Apple 1.2) and the country is enabled (decision D8).
      if (!featureEnabled(deps.config, auth.country, auth.platform, 'sexual_content_opt_in')) {
        throw errors.unavailable('not_available_here', 'This setting is not available here.');
      }
      const [prefs] = await db
        .select()
        .from(contactPreferences)
        .where(eq(contactPreferences.userId, auth.userId));
      if (prefs?.images !== 'including_intimate') {
        throw errors.conflict(
          'images_setting',
          'First allow intimate images in your message settings.',
        );
      }
      const [myIntents, theirIntents] = await Promise.all([
        intentsOf(db, auth.userId),
        intentsOf(db, m.otherId),
      ]);
      if (isNonSexualContext(myIntents, theirIntents)) {
        throw errors.conflict(
          'non_sexual_context',
          'Intimate images are not available in friendship or chat connections.',
        );
      }
    }
    // Withdrawal is always allowed, from any platform, and applies to every image sent after this moment.
    await db
      .update(conversationMembers)
      .set({ intimateConsentAt: granted ? deps.clock() : null })
      .where(
        and(
          eq(conversationMembers.conversationId, id),
          eq(conversationMembers.userId, auth.userId),
        ),
      );
    return { granted };
  });

  app.post(
    '/v1/conversations/:id/read',
    { config: { access: 'account' } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { id } = parse(z.object({ id: uuidSchema }), request.params);
      await membershipFor(db, id, auth.userId);
      await db
        .update(conversationMembers)
        .set({ lastReadAt: deps.clock() })
        .where(
          and(
            eq(conversationMembers.conversationId, id),
            eq(conversationMembers.userId, auth.userId),
          ),
        );
      return reply.code(204).send();
    },
  );

  app.put('/v1/conversations/:id/mute', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { muted } = parse(z.object({ muted: z.boolean() }), request.body);
    await membershipFor(db, id, auth.userId);
    await db
      .update(conversationMembers)
      .set({ muted })
      .where(
        and(
          eq(conversationMembers.conversationId, id),
          eq(conversationMembers.userId, auth.userId),
        ),
      );
    return { muted };
  });

  /** Unmatch: ends the conversation for both people and clears likes so it does not instantly re-form. */
  app.post(
    '/v1/conversations/:id/leave',
    { config: { access: 'account' } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { id } = parse(z.object({ id: uuidSchema }), request.params);
      const m = await membershipFor(db, id, auth.userId);
      const now = deps.clock();
      await db.transaction(async (tx) => {
        await tx
          .update(conversations)
          .set({ closedAt: now })
          .where(and(eq(conversations.id, id), isNull(conversations.closedAt)));
        await tx
          .delete(likes)
          .where(
            or(
              and(eq(likes.fromUserId, auth.userId), eq(likes.toUserId, m.otherId)),
              and(eq(likes.fromUserId, m.otherId), eq(likes.toUserId, auth.userId)),
            ),
          );
      });
      deps.events.publish(m.otherId, { type: 'conversation', conversationId: id });
      return reply.code(204).send();
    },
  );

  /** Removes the conversation from the caller's list and ends it. Messages are kept under the retention policy for reports. */
  app.delete('/v1/conversations/:id', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    await membershipFor(db, id, auth.userId);
    const now = deps.clock();
    await db
      .update(conversations)
      .set({ closedAt: now })
      .where(and(eq(conversations.id, id), isNull(conversations.closedAt)));
    await db
      .update(conversationMembers)
      .set({ hiddenAt: now })
      .where(
        and(
          eq(conversationMembers.conversationId, id),
          eq(conversationMembers.userId, auth.userId),
        ),
      );
    return reply.code(204).send();
  });
}
