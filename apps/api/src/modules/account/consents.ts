import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client.js';
import { CONSENT_PURPOSES, consentRecords, type ConsentPurpose } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { requireAuth } from '../../plugins/auth.js';

/** Current version of the terms and community standards wording. Bump when the text changes. */
export const TERMS_VERSION = '2026-09-24-draft';

/** Records a change only when it differs from the latest record for that purpose, so repeated saves do not flood the log. */
export async function recordConsent(
  db: Database,
  userId: string,
  purpose: ConsentPurpose,
  granted: boolean,
  version?: string,
): Promise<void> {
  const [last] = await db
    .select({ granted: consentRecords.granted, version: consentRecords.version })
    .from(consentRecords)
    .where(and(eq(consentRecords.userId, userId), eq(consentRecords.purpose, purpose)))
    .orderBy(desc(consentRecords.createdAt))
    .limit(1);
  if (last ? last.granted === granted && (last.version ?? undefined) === version : !granted) return;
  await db.insert(consentRecords).values({ userId, purpose, granted, version: version ?? null });
}

export function consentRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/v1/account/consents', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const history = await deps.db
      .select({
        purpose: consentRecords.purpose,
        granted: consentRecords.granted,
        version: consentRecords.version,
        at: consentRecords.createdAt,
      })
      .from(consentRecords)
      .where(eq(consentRecords.userId, auth.userId))
      .orderBy(desc(consentRecords.createdAt));
    const current = Object.fromEntries(
      CONSENT_PURPOSES.map((p) => [p, history.find((h) => h.purpose === p)?.granted ?? false]),
    );
    return { current, history };
  });
}
