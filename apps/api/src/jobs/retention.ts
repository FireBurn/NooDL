import { and, eq, inArray, isNotNull, lte, notExists, or, sql } from 'drizzle-orm';
import { chatRequests, conversations, media, messages, reports, sessions } from '../db/schema.js';
import type { Deps } from '../deps.js';
import { DAY_MS } from '../lib/time.js';

/** Clears evidence copied into closed reports once its retention date has passed. The report record itself remains. */
export async function deleteExpiredReportEvidence(deps: Deps): Promise<number> {
  const now = deps.clock();
  const rows = await deps.db
    .update(reports)
    .set({ evidence: { messages: [] }, details: null, evidenceDeleteAfter: null })
    .where(and(isNotNull(reports.evidenceDeleteAfter), lte(reports.evidenceDeleteAfter, now)))
    .returning({ id: reports.id });
  return rows.length;
}

export async function deleteExpiredSessions(deps: Deps): Promise<number> {
  const now = deps.clock();
  const rows = await deps.db
    .delete(sessions)
    .where(or(lte(sessions.expiresAt, now), isNotNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  return rows.length;
}

/**
 * Messages and images in conversations that ended this long ago are deleted.
 * Copies already attached to reports follow the report's own retention.
 * Provisional period (DECISIONS.md Q3).
 */
export const CLOSED_CONVERSATION_RETENTION_MS = 90 * DAY_MS;
/** Chat-request face photos no longer attached to a live request. */
export const ORPHAN_FACE_PHOTO_RETENTION_MS = 30 * DAY_MS;

export async function deleteClosedConversationContent(deps: Deps): Promise<number> {
  const cutoff = new Date(deps.clock().getTime() - CLOSED_CONVERSATION_RETENTION_MS);
  const old = await deps.db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(isNotNull(conversations.closedAt), lte(conversations.closedAt, cutoff)));
  let deleted = 0;
  for (const { id } of old) {
    const withMedia = await deps.db
      .select({ mediaId: messages.mediaId })
      .from(messages)
      .where(and(eq(messages.conversationId, id), isNotNull(messages.mediaId)));
    const mediaIds = withMedia.map((m) => m.mediaId).filter((m): m is string => m !== null);
    if (mediaIds.length > 0) {
      const files = await deps.db.select().from(media).where(inArray(media.id, mediaIds));
      for (const f of files) await deps.storage.delete('message-media', f.storageKey);
    }
    const removed = await deps.db
      .delete(messages)
      .where(eq(messages.conversationId, id))
      .returning({ id: messages.id });
    if (mediaIds.length > 0) await deps.db.delete(media).where(inArray(media.id, mediaIds));
    deleted += removed.length;
  }
  return deleted;
}

/** Deletes files for rejected uploads and for face photos no longer attached to a live request. */
export async function deleteUnusedMedia(deps: Deps): Promise<number> {
  const now = deps.clock();
  const rejected = await deps.db.select().from(media).where(eq(media.status, 'rejected'));
  const cutoff = new Date(now.getTime() - ORPHAN_FACE_PHOTO_RETENTION_MS);
  const oldFaces = await deps.db
    .select()
    .from(media)
    .where(
      and(
        eq(media.purpose, 'request_face'),
        lte(media.createdAt, cutoff),
        notExists(
          deps.db
            .select({ one: sql`1` })
            .from(chatRequests)
            .where(
              and(
                eq(chatRequests.facePhotoId, media.id),
                inArray(chatRequests.status, ['pending', 'accepted']),
              ),
            ),
        ),
      ),
    );
  const items = [...rejected, ...oldFaces];
  for (const item of items) {
    await deps.storage.delete(
      item.purpose === 'profile' ? 'profile-media' : 'message-media',
      item.storageKey,
    );
    await deps.db.delete(media).where(eq(media.id, item.id));
  }
  return items.length;
}
