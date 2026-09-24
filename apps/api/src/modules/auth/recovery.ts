import { emailSchema, uuidSchema } from '@noodl/shared';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { profiles, recoveryRequests, users, verificationChecks } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { DAY_MS } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { audit, requireStaff, staffGuard } from '../staff/auth.js';
import { issueAccountToken, revokeAllSessions } from './routes.js';

export function recoveryRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, mailer, config } = deps;

  app.post(
    '/v1/auth/recovery',
    { config: { access: 'none', rateLimit: { max: 3, timeWindow: DAY_MS } } },
    async (request, reply) => {
      const body = parse(
        z.object({
          email: emailSchema,
          newEmail: emailSchema,
          details: z.string().trim().min(20).max(2000),
        }),
        request.body,
      );
      const [user] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.email));
      await db
        .insert(recoveryRequests)
        .values({ userId: user?.id ?? null, newEmail: body.newEmail, details: body.details });
      await mailer.send({
        to: body.newEmail,
        subject: 'Your NooDL account recovery request',
        text: 'We have your request. A person at NooDL will review it, which can take a few days. We may ask you to complete a live face check. If you did not ask for this, you can ignore this email.',
      });
      // The same answer whether or not an account exists.
      return reply.code(202).send({ status: 'received' });
    },
  );

  const reviewer = {
    preHandler: staffGuard(deps, ['verification_reviewer']),
    config: { access: 'none' as const },
  };

  app.get('/staff/v1/recovery', reviewer, async (request) => {
    const s = requireStaff(request);
    const rows = await db
      .select({ request: recoveryRequests, nickname: profiles.nickname })
      .from(recoveryRequests)
      .leftJoin(profiles, eq(profiles.userId, recoveryRequests.userId))
      .where(and(eq(recoveryRequests.status, 'open'), isNotNull(recoveryRequests.userId)))
      .orderBy(asc(recoveryRequests.createdAt));
    const out = [];
    for (const { request: r, nickname } of rows) {
      const passed = await db
        .select({ check: verificationChecks.check })
        .from(verificationChecks)
        .where(
          and(
            eq(verificationChecks.userId, r.userId as string),
            eq(verificationChecks.state, 'passed'),
          ),
        );
      out.push({
        id: r.id,
        nickname,
        details: r.details,
        createdAt: r.createdAt,
        passedChecks: passed.map((p) => p.check),
      });
    }
    await audit(db, s.staffId, 'list_recovery', 'user', null);
    return { requests: out };
  });

  app.post('/staff/v1/recovery/:id/decide', reviewer, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { outcome } = parse(z.object({ outcome: z.enum(['approved', 'refused']) }), request.body);
    const now = deps.clock();
    if (outcome === 'approved') {
      const [pending] = await db.select().from(recoveryRequests).where(eq(recoveryRequests.id, id));
      const clash = pending
        ? await db.select({ id: users.id }).from(users).where(eq(users.email, pending.newEmail))
        : [];
      if (clash.length > 0)
        throw errors.conflict(
          'email_in_use',
          'The new email address already belongs to an account.',
        );
    }
    const [row] = await db
      .update(recoveryRequests)
      .set({ status: outcome, reviewerId: s.staffId, decidedAt: now })
      .where(and(eq(recoveryRequests.id, id), eq(recoveryRequests.status, 'open')))
      .returning();
    if (!row?.userId) throw errors.notFound();
    if (outcome === 'approved') {
      await db
        .update(users)
        .set({ email: row.newEmail, emailConfirmedAt: now })
        .where(eq(users.id, row.userId));
      await revokeAllSessions(db, row.userId, now);
      const token = await issueAccountToken(db, row.userId, 'reset_password', now);
      await mailer.send({
        to: row.newEmail,
        subject: 'Your NooDL account has been recovered',
        text: `Your account now uses this email address. Choose a new password within 30 minutes:\n\n${config.webAppUrl}/reset-password#token=${token}`,
      });
    }
    await audit(db, s.staffId, 'decide_recovery', 'user', row.userId, { outcome });
    return { status: outcome };
  });
}
