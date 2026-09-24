import type { Database } from '../../db/client.js';
import { conversationMembers, conversations } from '../../db/schema.js';
import { openConversationBetween, orderedPair } from '../relations.js';

/** Returns the open conversation between two people, creating it if needed. */
export async function ensureConversation(
  db: Database,
  a: string,
  b: string,
  origin: 'match' | 'request',
): Promise<string> {
  const existing = await openConversationBetween(db, a, b);
  if (existing) return existing.id;
  const [userA, userB] = orderedPair(a, b);
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(conversations)
      .values({ userA, userB, origin })
      .onConflictDoNothing()
      .returning({ id: conversations.id });
    if (!created) {
      const raced = await openConversationBetween(tx as unknown as Database, a, b);
      if (!raced) throw new Error('Conversation insert conflicted but none was found');
      return raced.id;
    }
    await tx.insert(conversationMembers).values([
      { conversationId: created.id, userId: userA },
      { conversationId: created.id, userId: userB },
    ]);
    return created.id;
  });
}
