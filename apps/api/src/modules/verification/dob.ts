import { ageFromIso, isoDateSchema, minimumAgeFor, uuidSchema } from '@noodl/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dateOfBirthChanges, reports, users, verificationChecks } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { parse } from '../../lib/validate.js';
import { requireAuth } from '../../plugins/auth.js';
import { audit, requireStaff, staffGuard } from '../staff/auth.js';

export function dateOfBirthRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.post(
    '/v1/account/date-of-birth',
    { config: { access: 'account', rateLimit: { max: 3, timeWindow: 24 * 3_600_000 } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const body = parse(
        z.object({ dateOfBirth: isoDateSchema, reason: z.string().trim().min(5).max(500) }),
        request.body,
      );
      const open = await db
        .select({ id: dateOfBirthChanges.id })
        .from(dateOfBirthChanges)
        .where(
          and(eq(dateOfBirthChanges.userId, auth.userId), eq(dateOfBirthChanges.status, 'open')),
        );
      if (open.length > 0)
        throw errors.conflict('change_pending', 'You already have a change waiting for review.');
      await db
        .insert(dateOfBirthChanges)
        .values({
          userId: auth.userId,
          requestedDateOfBirth: body.dateOfBirth,
          reason: body.reason,
        });
      return reply.code(202).send({ status: 'pending_review' });
    },
  );

  const reviewer = {
    preHandler: staffGuard(deps, ['verification_reviewer']),
    config: { access: 'none' as const },
  };

  app.get('/staff/v1/date-of-birth-changes', reviewer, async (request) => {
    const s = requireStaff(request);
    const rows = await db
      .select({ change: dateOfBirthChanges, current: users.dateOfBirth })
      .from(dateOfBirthChanges)
      .innerJoin(users, eq(users.id, dateOfBirthChanges.userId))
      .where(eq(dateOfBirthChanges.status, 'open'))
      .orderBy(asc(dateOfBirthChanges.createdAt));
    await audit(db, s.staffId, 'list_dob_changes', 'user', null);
    return {
      changes: rows.map(({ change, current }) => ({
        id: change.id,
        currentDateOfBirth: current,
        requestedDateOfBirth: change.requestedDateOfBirth,
        reason: change.reason,
        createdAt: change.createdAt,
      })),
    };
  });

  app.post('/staff/v1/date-of-birth-changes/:id/decide', reviewer, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { outcome } = parse(z.object({ outcome: z.enum(['approved', 'refused']) }), request.body);
    const now = deps.clock();
    const [change] = await db
      .update(dateOfBirthChanges)
      .set({ status: outcome, reviewerId: s.staffId, decidedAt: now })
      .where(and(eq(dateOfBirthChanges.id, id), eq(dateOfBirthChanges.status, 'open')))
      .returning();
    if (!change) throw errors.notFound();
    if (outcome === 'approved') {
      const [user] = await db
        .select({ country: users.country })
        .from(users)
        .where(eq(users.id, change.userId));
      await db
        .update(users)
        .set({ dateOfBirth: change.requestedDateOfBirth })
        .where(eq(users.id, change.userId));
      // The previous age check was against the old date, so it no longer stands.
      await db
        .update(verificationChecks)
        .set({ expiresAt: now })
        .where(
          and(
            eq(verificationChecks.userId, change.userId),
            eq(verificationChecks.check, 'age'),
            eq(verificationChecks.state, 'passed'),
          ),
        );
      const age = ageFromIso(change.requestedDateOfBirth, now);
      if (age !== null && age < minimumAgeFor(user?.country ?? 'GB')) {
        await db.insert(reports).values({
          reporterId: null,
          subjectId: change.userId,
          category: 'underage',
          details: 'Date of birth correction gives an age under the minimum.',
          priority: 'urgent',
        });
      }
    }
    await audit(db, s.staffId, 'decide_dob_change', 'user', change.userId, { outcome });
    return { status: outcome };
  });
}
