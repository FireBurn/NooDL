import { type ClientPlatform } from '@noodl/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { media } from '../../db/schema.js';
import { chatRequests, conversationMembers, conversations, messages } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { featureEnabled } from '../../lib/features.js';
import { assertProfileVisible } from '../profiles/routes.js';
import { canSee } from '../profiles/view.js';
import { isBlockedEitherWay, viewerRelation } from '../relations.js';

export interface MediaViewer {
  userId: string;
  platform: ClientPlatform;
  country: string;
}

export type MediaRow = typeof media.$inferSelect;

/**
 * The only authorisation check for reading media. It runs when a URL is
 * issued and again when the URL is used, so blocks, unmatches and removals
 * take effect immediately.
 */
export async function canViewMedia(
  deps: Deps,
  viewer: MediaViewer,
  item: MediaRow,
): Promise<boolean> {
  if (item.ownerId === viewer.userId) return item.status !== 'removed';
  if (item.status !== 'ready') return false;
  const { db } = deps;
  if (await isBlockedEitherWay(db, item.ownerId, viewer.userId)) return false;

  switch (item.purpose) {
    case 'profile': {
      try {
        await assertProfileVisible(deps, item.ownerId, viewer.userId);
      } catch {
        return false;
      }
      const relation = await viewerRelation(db, item.ownerId, viewer.userId);
      return canSee(item.visibility ?? 'private', relation);
    }
    case 'request_face': {
      const rows = await db
        .select({ id: chatRequests.id })
        .from(chatRequests)
        .where(
          and(
            eq(chatRequests.facePhotoId, item.id),
            eq(chatRequests.recipientId, viewer.userId),
            inArray(chatRequests.status, ['pending', 'accepted']),
          ),
        )
        .limit(1);
      return rows.length > 0;
    }
    case 'message': {
      const [row] = await db
        .select({ intimate: messages.intimate })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .innerJoin(
          conversationMembers,
          and(
            eq(conversationMembers.conversationId, conversations.id),
            eq(conversationMembers.userId, viewer.userId),
          ),
        )
        .where(
          and(
            eq(messages.mediaId, item.id),
            eq(messages.delivery, 'delivered'),
            isNull(messages.removedAt),
            isNull(conversations.closedAt),
          ),
        )
        .limit(1);
      if (!row) return false;
      if (
        row.intimate &&
        !featureEnabled(deps.config, viewer.country, viewer.platform, 'intimate_media')
      )
        return false;
      return true;
    }
  }
}
