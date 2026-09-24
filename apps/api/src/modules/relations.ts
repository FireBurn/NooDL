import { and, eq, isNull, or } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { blocks, chosenViewers, conversations, users } from '../db/schema.js';

/** True if either person has blocked the other. Blocks are always bidirectional in effect. */
export async function isBlockedEitherWay(db: Database, a: string, b: string): Promise<boolean> {
  const rows = await db
    .select({ blockerId: blocks.blockerId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
        and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export function orderedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export async function openConversationBetween(db: Database, a: string, b: string) {
  const [userA, userB] = orderedPair(a, b);
  const [row] = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.userA, userA),
        eq(conversations.userB, userB),
        isNull(conversations.closedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function isChosenViewer(
  db: Database,
  ownerId: string,
  viewerId: string,
): Promise<boolean> {
  const rows = await db
    .select({ ownerId: chosenViewers.ownerId })
    .from(chosenViewers)
    .where(and(eq(chosenViewers.ownerId, ownerId), eq(chosenViewers.viewerId, viewerId)))
    .limit(1);
  return rows.length > 0;
}

export async function isActiveUser(db: Database, userId: string): Promise<boolean> {
  const [row] = await db.select({ status: users.status }).from(users).where(eq(users.id, userId));
  return row?.status === 'active';
}

/** How the viewer relates to the profile owner, for field visibility. */
export interface ViewerRelation {
  self: boolean;
  matched: boolean;
  chosen: boolean;
}

export async function viewerRelation(
  db: Database,
  ownerId: string,
  viewerId: string,
): Promise<ViewerRelation> {
  if (ownerId === viewerId) return { self: true, matched: true, chosen: true };
  const [conversation, chosen] = await Promise.all([
    openConversationBetween(db, ownerId, viewerId),
    isChosenViewer(db, ownerId, viewerId),
  ]);
  return { self: false, matched: conversation !== null, chosen };
}
