import { and, isNotNull, lte, or } from 'drizzle-orm';
import { reports, sessions } from '../db/schema.js';
import type { Deps } from '../deps.js';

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
