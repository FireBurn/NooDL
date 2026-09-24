import { SANCTIONS, uuidSchema, type Sanction } from '@noodl/shared';
import { and, asc, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import {
  appeals,
  auditLog,
  media,
  messages,
  reports,
  restrictedIdentifiers,
  sanctions,
  staff,
  staffSessions,
  users,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { burnPasswordCheck, verifyPassword } from '../../lib/passwords.js';
import { DAY_MS } from '../../lib/time.js';
import { hashToken, identifierHash, randomToken } from '../../lib/tokens.js';
import { parse } from '../../lib/validate.js';
import { revokeAllSessions } from '../auth/routes.js';
import { bucketFor } from '../media/routes.js';
import { REPORT_EVIDENCE_RETENTION_MS } from '../safety/reports.js';
import {
  audit,
  requireStaff,
  STAFF_COOKIE,
  STAFF_SESSION_TTL_MS,
  staffGuard,
  verifyStaffTotp,
} from './auth.js';

const MODERATORS = ['moderator', 'senior_moderator'] as const;
const SENIOR = ['senior_moderator'] as const;

const sanctionSchema = z.object({
  subjectId: uuidSchema,
  reportId: uuidSchema.optional(),
  kind: z.enum(SANCTIONS),
  reasonCode: z.string().trim().min(2).max(60),
  notice: z.string().trim().min(10).max(1000),
  durationDays: z.number().int().min(1).max(365).optional(),
  messageIds: z.array(uuidSchema).max(100).optional(),
});

/** Sanctions that only a senior moderator may apply or reverse. */
const SENIOR_ONLY: readonly Sanction[] = ['permanent_ban'];

async function applySanctionEffects(
  db: Database,
  kek: Buffer,
  input: z.infer<typeof sanctionSchema>,
  now: Date,
): Promise<Date | null> {
  switch (input.kind) {
    case 'temporary_suspension': {
      const until = new Date(now.getTime() + (input.durationDays ?? 7) * DAY_MS);
      await db
        .update(users)
        .set({ status: 'suspended', suspendedUntil: until })
        .where(eq(users.id, input.subjectId));
      await revokeAllSessions(db, input.subjectId, now);
      return until;
    }
    case 'permanent_ban': {
      await db
        .update(users)
        .set({ status: 'banned', suspendedUntil: null })
        .where(eq(users.id, input.subjectId));
      await revokeAllSessions(db, input.subjectId, now);
      const [subject] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, input.subjectId));
      if (subject) {
        await db
          .insert(restrictedIdentifiers)
          .values({ identifierHash: identifierHash(kek, subject.email), reason: 'permanent_ban' })
          .onConflictDoNothing();
      }
      return null;
    }
    case 'content_removal':
      if (input.messageIds?.length) {
        await db
          .update(messages)
          .set({ removedAt: now })
          .where(
            and(inArray(messages.id, input.messageIds), eq(messages.senderId, input.subjectId)),
          );
      }
      return null;
    case 'warning':
    case 'feature_restriction':
      return input.durationDays ? new Date(now.getTime() + input.durationDays * DAY_MS) : null;
  }
}

async function reverseSanctionEffects(
  db: Database,
  kek: Buffer,
  sanction: typeof sanctions.$inferSelect,
): Promise<void> {
  if (sanction.kind === 'permanent_ban') {
    const [subject] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, sanction.subjectId));
    if (subject) {
      await db
        .delete(restrictedIdentifiers)
        .where(eq(restrictedIdentifiers.identifierHash, identifierHash(kek, subject.email)));
    }
  }
  if (sanction.kind === 'temporary_suspension' || sanction.kind === 'permanent_ban') {
    const [user] = await db
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, sanction.subjectId));
    if (user?.status === 'suspended' || user?.status === 'banned') {
      await db
        .update(users)
        .set({ status: 'active', suspendedUntil: null })
        .where(eq(users.id, sanction.subjectId));
    }
  }
  if (sanction.kind === 'content_removal') {
    // Removed messages stay removed; restoring them would need a fresh decision on each message.
  }
}

async function distinctReporters(db: Database, subjectId: string, now: Date): Promise<number> {
  const rows = await db
    .selectDistinct({ reporterId: reports.reporterId })
    .from(reports)
    .where(
      and(
        eq(reports.subjectId, subjectId),
        gt(reports.createdAt, new Date(now.getTime() - 30 * DAY_MS)),
      ),
    );
  return rows.length;
}

export function staffRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;
  const moderator = {
    preHandler: staffGuard(deps, MODERATORS),
    config: { access: 'none' as const },
  };
  const senior = { preHandler: staffGuard(deps, SENIOR), config: { access: 'none' as const } };

  app.post(
    '/staff/v1/login',
    { config: { access: 'none', rateLimit: { max: 5, timeWindow: 15 * 60_000 } } },
    async (request, reply) => {
      const body = parse(
        z.object({
          email: z.string().trim().toLowerCase().max(254),
          password: z.string().min(1).max(128),
          code: z.string().regex(/^\d{6}$/),
        }),
        request.body,
      );
      const now = deps.clock();
      const [member] = await db.select().from(staff).where(eq(staff.email, body.email));
      const fail = () => errors.badRequest('invalid_credentials', 'Those details do not match.');
      if (!member || member.disabledAt) {
        await burnPasswordCheck(body.password);
        throw fail();
      }
      if (!(await verifyPassword(member.passwordHash, body.password))) throw fail();
      const step = member.totpSecret
        ? await verifyStaffTotp(
            deps.keys,
            member.totpSecret,
            body.code,
            member.email,
            now,
            member.totpLastStep,
          )
        : null;
      if (step === null) {
        await audit(db, member.id, 'login_failed_second_factor', 'staff', member.id);
        throw fail();
      }
      await db.update(staff).set({ totpLastStep: step }).where(eq(staff.id, member.id));
      const token = randomToken();
      await db.insert(staffSessions).values({
        staffId: member.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + STAFF_SESSION_TTL_MS),
      });
      await audit(db, member.id, 'login', 'staff', member.id);
      reply.setCookie(STAFF_COOKIE, token, {
        httpOnly: true,
        secure: deps.config.env === 'production',
        sameSite: 'strict',
        path: '/staff',
        maxAge: STAFF_SESSION_TTL_MS / 1000,
      });
      return { token, roles: member.roles, displayName: member.displayName };
    },
  );

  app.post(
    '/staff/v1/logout',
    {
      ...moderator,
      preHandler: staffGuard(deps, [
        'moderator',
        'senior_moderator',
        'verification_reviewer',
        'administrator',
        'auditor',
      ]),
    },
    async (request, reply) => {
      const s = requireStaff(request);
      await db
        .update(staffSessions)
        .set({ revokedAt: deps.clock() })
        .where(eq(staffSessions.id, s.sessionId));
      reply.clearCookie(STAFF_COOKIE, { path: '/staff' });
      return reply.code(204).send();
    },
  );

  const anyStaff = staffGuard(deps, [
    'moderator',
    'senior_moderator',
    'verification_reviewer',
    'administrator',
    'auditor',
  ]);

  app.get('/staff/v1/me', { preHandler: anyStaff, config: { access: 'none' } }, async (request) => {
    const s = requireStaff(request);
    const [member] = await db
      .select({ displayName: staff.displayName })
      .from(staff)
      .where(eq(staff.id, s.staffId));
    return { roles: s.roles, displayName: member?.displayName ?? '' };
  });

  app.get('/staff/v1/reports', moderator, async (request) => {
    const s = requireStaff(request);
    const q = parse(
      z.object({ status: z.enum(['open', 'in_review', 'actioned', 'dismissed']).default('open') }),
      request.query,
    );
    const rows = await db
      .select({
        id: reports.id,
        category: reports.category,
        priority: reports.priority,
        status: reports.status,
        assignedTo: reports.assignedTo,
        createdAt: reports.createdAt,
        nonSexualContext: reports.context,
      })
      .from(reports)
      .where(eq(reports.status, q.status))
      // Urgent first, then oldest first.
      .orderBy(desc(reports.priority), asc(reports.createdAt))
      .limit(100);
    await audit(db, s.staffId, 'list_reports', 'report', null, { status: q.status });
    return {
      reports: rows.map((r) => ({
        ...r,
        nonSexualContext: r.nonSexualContext?.nonSexualContext ?? false,
      })),
    };
  });

  app.post('/staff/v1/reports/:id/assign', moderator, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const [row] = await db
      .update(reports)
      .set({ assignedTo: s.staffId, status: 'in_review' })
      .where(and(eq(reports.id, id), inArray(reports.status, ['open', 'in_review'])))
      .returning({ id: reports.id });
    if (!row) throw errors.notFound();
    await audit(db, s.staffId, 'assign_report', 'report', id);
    return { status: 'in_review' };
  });

  /** Evidence is visible only to the assigned moderator or a senior moderator, and every read is audited. */
  app.get('/staff/v1/reports/:id', moderator, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const [report] = await db.select().from(reports).where(eq(reports.id, id));
    if (!report) throw errors.notFound();
    if (report.assignedTo !== s.staffId && !s.roles.includes('senior_moderator')) {
      throw errors.forbidden('not_assigned', 'Assign this report to yourself to see its evidence.');
    }
    const history = report.subjectId
      ? await db
          .select({
            id: sanctions.id,
            kind: sanctions.kind,
            reasonCode: sanctions.reasonCode,
            createdAt: sanctions.createdAt,
            reversed: sanctions.reversedAt,
          })
          .from(sanctions)
          .where(eq(sanctions.subjectId, report.subjectId))
          .orderBy(desc(sanctions.createdAt))
      : [];
    await audit(db, s.staffId, 'read_report_evidence', 'report', id);
    return {
      id: report.id,
      category: report.category,
      priority: report.priority,
      status: report.status,
      details: report.details,
      context: report.context,
      evidence: report.evidence,
      subjectId: report.subjectId,
      // The reporter's identity is not needed to judge the evidence and is withheld to prevent retaliation.
      createdAt: report.createdAt,
      subjectSanctionHistory: history.map((h) => ({ ...h, reversed: h.reversed !== null })),
      // How many distinct people have reported the same person recently; context for the moderator, never a trigger.
      recentDistinctReporters: report.subjectId
        ? await distinctReporters(db, report.subjectId, deps.clock())
        : 0,
    };
  });

  app.post('/staff/v1/reports/:id/close', moderator, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { outcome } = parse(
      z.object({ outcome: z.enum(['actioned', 'dismissed']) }),
      request.body,
    );
    const now = deps.clock();
    const [row] = await db
      .update(reports)
      .set({
        status: outcome,
        closedAt: now,
        evidenceDeleteAfter: new Date(now.getTime() + REPORT_EVIDENCE_RETENTION_MS),
      })
      .where(and(eq(reports.id, id), eq(reports.assignedTo, s.staffId)))
      .returning({ id: reports.id });
    if (!row) throw errors.notFound();
    await audit(db, s.staffId, 'close_report', 'report', id, { outcome });
    return { status: outcome };
  });

  /**
   * Legal hold for unlawful material or a preservation request. Only senior
   * moderators; every change is audited. See docs/UNLAWFUL_MATERIAL.md.
   */
  app.post('/staff/v1/reports/:id/legal-hold', senior, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { hold, reason } = parse(
      z.object({ hold: z.boolean(), reason: z.string().trim().min(3).max(200) }),
      request.body,
    );
    const [row] = await db
      .update(reports)
      .set(
        hold
          ? { legalHoldAt: deps.clock(), legalHoldBy: s.staffId }
          : { legalHoldAt: null, legalHoldBy: null },
      )
      .where(eq(reports.id, id))
      .returning({ id: reports.id });
    if (!row) throw errors.notFound();
    await audit(db, s.staffId, hold ? 'legal_hold_set' : 'legal_hold_released', 'report', id, {
      reason,
    });
    return { legalHold: hold };
  });

  app.post('/staff/v1/sanctions', moderator, async (request, reply) => {
    const s = requireStaff(request);
    const input = parse(sanctionSchema, request.body);
    if (SENIOR_ONLY.includes(input.kind) && !s.roles.includes('senior_moderator')) {
      throw errors.forbidden('senior_required', 'A senior moderator must make this decision.');
    }
    if (input.kind === 'temporary_suspension' && !input.durationDays) {
      throw errors.validation({ durationDays: 'Give the length of the suspension' });
    }
    const [subject] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, input.subjectId));
    if (!subject) throw errors.notFound();
    const now = deps.clock();
    const expiresAt = await applySanctionEffects(db, deps.config.keyEncryptionKey, input, now);
    const [row] = await db
      .insert(sanctions)
      .values({
        subjectId: input.subjectId,
        reportId: input.reportId ?? null,
        staffId: s.staffId,
        kind: input.kind,
        reasonCode: input.reasonCode,
        notice: input.notice,
        expiresAt,
      })
      .returning({ id: sanctions.id });
    await audit(db, s.staffId, 'apply_sanction', 'user', input.subjectId, {
      kind: input.kind,
      reasonCode: input.reasonCode,
    });
    return reply.code(201).send({ id: row?.id, kind: input.kind, expiresAt });
  });

  app.post('/staff/v1/sanctions/:id/reverse', senior, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const [row] = await db
      .update(sanctions)
      .set({ reversedAt: deps.clock(), reversedBy: s.staffId })
      .where(and(eq(sanctions.id, id), isNull(sanctions.reversedAt)))
      .returning();
    if (!row) throw errors.notFound();
    await reverseSanctionEffects(db, deps.config.keyEncryptionKey, row);
    await audit(db, s.staffId, 'reverse_sanction', 'sanction', id);
    return { reversed: true };
  });

  app.get('/staff/v1/appeals', moderator, async (request) => {
    const s = requireStaff(request);
    const rows = await db
      .select({ appeal: appeals, sanction: sanctions })
      .from(appeals)
      .innerJoin(sanctions, eq(sanctions.id, appeals.sanctionId))
      .where(eq(appeals.status, 'open'))
      .orderBy(asc(appeals.createdAt));
    await audit(db, s.staffId, 'list_appeals', 'appeal', null);
    return {
      appeals: rows.map(({ appeal, sanction }) => ({
        id: appeal.id,
        statement: appeal.statement,
        createdAt: appeal.createdAt,
        sanction: {
          id: sanction.id,
          kind: sanction.kind,
          reasonCode: sanction.reasonCode,
          notice: sanction.notice,
          staffId: sanction.staffId,
        },
      })),
    };
  });

  /** Appeals are decided by someone other than the moderator who made the original decision. */
  app.post('/staff/v1/appeals/:id/decide', moderator, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { outcome } = parse(
      z.object({ outcome: z.enum(['upheld', 'overturned']) }),
      request.body,
    );
    const [row] = await db
      .select({ appeal: appeals, sanction: sanctions })
      .from(appeals)
      .innerJoin(sanctions, eq(sanctions.id, appeals.sanctionId))
      .where(and(eq(appeals.id, id), eq(appeals.status, 'open')));
    if (!row) throw errors.notFound();
    if (row.sanction.staffId === s.staffId) {
      throw errors.forbidden(
        'same_reviewer',
        'Another moderator must review an appeal against your decision.',
      );
    }
    if (
      outcome === 'overturned' &&
      SENIOR_ONLY.includes(row.sanction.kind) &&
      !s.roles.includes('senior_moderator')
    ) {
      throw errors.forbidden('senior_required', 'A senior moderator must decide this appeal.');
    }
    const now = deps.clock();
    await db
      .update(appeals)
      .set({ status: outcome, reviewerId: s.staffId, decidedAt: now })
      .where(eq(appeals.id, id));
    if (outcome === 'overturned') {
      await db
        .update(sanctions)
        .set({ reversedAt: now, reversedBy: s.staffId })
        .where(eq(sanctions.id, row.sanction.id));
      await reverseSanctionEffects(db, deps.config.keyEncryptionKey, row.sanction);
    }
    await audit(db, s.staffId, 'decide_appeal', 'appeal', id, { outcome });
    return { status: outcome };
  });

  app.get('/staff/v1/media/pending', moderator, async (request) => {
    const s = requireStaff(request);
    const rows = await db
      .select({ id: media.id, purpose: media.purpose, createdAt: media.createdAt })
      .from(media)
      .where(eq(media.status, 'pending_review'))
      .orderBy(asc(media.createdAt))
      .limit(50);
    await audit(db, s.staffId, 'list_pending_media', 'media', null);
    return { media: rows };
  });

  app.get('/staff/v1/media/:id/content', moderator, async (request, reply) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const [item] = await db.select().from(media).where(eq(media.id, id));
    if (!item || item.status === 'removed') throw errors.notFound();
    const body = await deps.storage.get(bucketFor(item.purpose), item.storageKey);
    if (!body) throw errors.notFound();
    await audit(db, s.staffId, 'view_media', 'media', id);
    return reply
      .header('content-type', item.mimeType)
      .header('cache-control', 'no-store')
      .send(body);
  });

  app.post('/staff/v1/media/:id/decide', moderator, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { outcome } = parse(z.object({ outcome: z.enum(['approve', 'reject']) }), request.body);
    const [row] = await db
      .update(media)
      .set({
        status: outcome === 'approve' ? 'ready' : 'rejected',
        classifierVerdict: outcome === 'approve' ? 'safe' : 'explicit',
      })
      .where(and(eq(media.id, id), eq(media.status, 'pending_review')))
      .returning({ id: media.id });
    if (!row) throw errors.notFound();
    await audit(db, s.staffId, 'decide_media', 'media', id, { outcome });
    return { status: outcome === 'approve' ? 'ready' : 'rejected' };
  });

  app.get(
    '/staff/v1/audit',
    { preHandler: staffGuard(deps, ['auditor', 'administrator']), config: { access: 'none' } },
    async (request) => {
      const s = requireStaff(request);
      const q = parse(
        z.object({
          targetType: z.string().max(40).optional(),
          targetId: z.string().max(80).optional(),
        }),
        request.query,
      );
      const conditions = [];
      if (q.targetType) conditions.push(eq(auditLog.targetType, q.targetType));
      if (q.targetId) conditions.push(eq(auditLog.targetId, q.targetId));
      const rows = await db
        .select()
        .from(auditLog)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(auditLog.createdAt))
        .limit(200);
      await audit(db, s.staffId, 'read_audit_log', 'audit', null);
      return { entries: rows };
    },
  );
}
