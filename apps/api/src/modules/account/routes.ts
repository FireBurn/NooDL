import {
  ACTIVATION_CHECKS,
  ageFromIso,
  countryRules,
  emergencyNumberFor,
  FEATURES,
  VERIFICATION_CHECKS,
  type Feature,
  type VerificationCheck,
  type VerificationState,
} from '@noodl/shared';
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client.js';
import { users, verificationChecks } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { featureEnabled } from '../../lib/features.js';
import { errors } from '../../lib/errors.js';
import { requireAuth } from '../../plugins/auth.js';

export interface CheckSummary {
  check: VerificationCheck;
  state: VerificationState;
  decidedAt: Date | null;
  expiresAt: Date | null;
}

/** Latest state of each verification check for a person. */
export async function checkSummaries(
  db: Database,
  userId: string,
  now: Date,
): Promise<CheckSummary[]> {
  const rows = await db
    .select()
    .from(verificationChecks)
    .where(eq(verificationChecks.userId, userId))
    .orderBy(desc(verificationChecks.submittedAt));
  return VERIFICATION_CHECKS.map((check) => {
    // Unfinished and withdrawn attempts do not replace an earlier decision.
    const latest = rows.find(
      (r) => r.check === check && r.state !== 'not_started' && r.state !== 'withdrawn',
    );
    if (!latest) return { check, state: 'not_started' as const, decidedAt: null, expiresAt: null };
    const expired =
      latest.state === 'passed' && latest.expiresAt !== null && latest.expiresAt <= now;
    return {
      check,
      state: expired ? ('expired' as const) : latest.state,
      decidedAt: latest.decidedAt,
      expiresAt: latest.expiresAt,
    };
  });
}

export function accountRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.get('/v1/me', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const [user] = await db.select().from(users).where(eq(users.id, auth.userId));
    if (!user) throw errors.unauthenticated();
    const now = deps.clock();
    const checks = await checkSummaries(db, user.id, now);
    const features = Object.fromEntries(
      FEATURES.map((f) => [f, featureEnabled(deps.config, user.country, auth.platform, f)]),
    ) as Record<Feature, boolean>;
    return {
      id: user.id,
      email: user.email,
      status: auth.status,
      age: ageFromIso(user.dateOfBirth, now),
      country: {
        code: user.country,
        name: countryRules(user.country).name,
        emergencyNumber: emergencyNumberFor(user.country),
      },
      emailConfirmed: user.emailConfirmedAt !== null,
      suspendedUntil: auth.status === 'suspended' ? user.suspendedUntil : null,
      verification: { checks, requiredForActivation: ACTIVATION_CHECKS },
      features,
      platform: auth.platform,
    };
  });
}
