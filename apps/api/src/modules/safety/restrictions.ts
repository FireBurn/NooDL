import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { sanctions } from '../../db/schema.js';
import { errors } from '../../lib/errors.js';

/**
 * A feature restriction stops a person starting or continuing contact
 * (likes, requests, messages, images) while it lasts. They can still read,
 * report, block, appeal and manage their account.
 */
export async function assertMayContact(db: Database, userId: string, now: Date): Promise<void> {
  const [active] = await db
    .select({ expiresAt: sanctions.expiresAt })
    .from(sanctions)
    .where(
      and(
        eq(sanctions.subjectId, userId),
        eq(sanctions.kind, 'feature_restriction'),
        isNull(sanctions.reversedAt),
        or(isNull(sanctions.expiresAt), gt(sanctions.expiresAt, now)),
      ),
    )
    .limit(1);
  if (active) {
    throw errors.forbidden(
      'contact_restricted',
      active.expiresAt
        ? `You cannot contact people until ${active.expiresAt.toISOString().slice(0, 10)}. See your account notices for details.`
        : 'You cannot contact people at the moment. See your account notices for details.',
    );
  }
}
