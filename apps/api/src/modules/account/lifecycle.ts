import { and, desc, eq, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import {
  chatRequests,
  consentRecords,
  contactPreferences,
  conversationMembers,
  conversations,
  healthReminders,
  locations,
  media,
  messages,
  profiles,
  reports,
  sanctions,
  users,
  verificationChecks,
  verificationEvidence,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { verifyPassword } from '../../lib/passwords.js';
import { DAY_MS } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { requireAuth, SESSION_COOKIE } from '../../plugins/auth.js';
import { revokeAllSessions } from '../auth/routes.js';
import { readDiary } from '../health/diary.js';
import { bucketFor } from '../media/routes.js';

/**
 * Closed accounts are erased this long after closure. The delay lets
 * in-flight jobs finish and gives moderators time to preserve evidence for
 * an open urgent case. Provisional (DATA_MAP.md).
 */
export const ERASURE_DELAY_MS = 7 * DAY_MS;

/** Immediately takes the account out of service. Erasure follows in `eraseClosedAccounts`. */
export async function closeAccount(db: Database, userId: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ status: 'deleted', deletionRequestedAt: now })
      .where(eq(users.id, userId));
    await tx.update(profiles).set({ discoverable: false }).where(eq(profiles.userId, userId));
    await tx
      .update(locations)
      .set({ mode: 'hidden', cell: null })
      .where(eq(locations.userId, userId));
    await tx
      .update(conversations)
      .set({ closedAt: now })
      .where(
        and(
          or(eq(conversations.userA, userId), eq(conversations.userB, userId)),
          isNull(conversations.closedAt),
        ),
      );
    await tx
      .update(chatRequests)
      .set({ status: 'withdrawn', respondedAt: now })
      .where(
        and(
          eq(chatRequests.status, 'pending'),
          or(eq(chatRequests.senderId, userId), eq(chatRequests.recipientId, userId)),
        ),
      );
  });
  await revokeAllSessions(db, userId, now);
}

/**
 * Erases closed accounts past the delay: stored files first, then the user
 * row, which cascades to their profile, messages, media records and
 * verification records. Evidence already copied into reports about them is
 * kept until the report's own retention date; reports they made lose the
 * link to them.
 */
export async function eraseClosedAccounts(deps: Deps): Promise<number> {
  const now = deps.clock();
  const due = await deps.db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.status, 'deleted'),
        lte(users.deletionRequestedAt, new Date(now.getTime() - ERASURE_DELAY_MS)),
      ),
    );
  for (const { id } of due) {
    // An account that is the subject of a case under legal hold is kept until the hold is released.
    const [held] = await deps.db
      .select({ id: reports.id })
      .from(reports)
      .where(and(eq(reports.subjectId, id), isNotNull(reports.legalHoldAt)))
      .limit(1);
    if (held) continue;
    const files = await deps.db.select().from(media).where(eq(media.ownerId, id));
    for (const f of files) await deps.storage.delete(bucketFor(f.purpose), f.storageKey);
    const evidence = await deps.db
      .select({ storageKey: verificationEvidence.storageKey })
      .from(verificationEvidence)
      .innerJoin(verificationChecks, eq(verificationChecks.id, verificationEvidence.checkId))
      .where(and(eq(verificationChecks.userId, id), isNull(verificationEvidence.deletedAt)));
    for (const e of evidence) await deps.storage.delete('verification-evidence', e.storageKey);
    await deps.db.delete(users).where(eq(users.id, id));
  }
  return due.length;
}

export function accountLifecycleRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.post(
    '/v1/account/delete',
    { config: { access: 'account', rateLimit: { max: 5, timeWindow: 3_600_000 } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { password } = parse(z.object({ password: z.string().min(1).max(128) }), request.body);
      const [user] = await db.select().from(users).where(eq(users.id, auth.userId));
      if (!user || !(await verifyPassword(user.passwordHash, password))) {
        throw errors.validation({ password: 'Your password is not correct' });
      }
      await closeAccount(db, auth.userId, deps.clock());
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return { status: 'closed', erasedWithinDays: ERASURE_DELAY_MS / DAY_MS };
    },
  );

  /**
   * Everything NooDL holds about the person, in one JSON document. Other
   * people appear only by nickname; verification evidence is described but
   * not included, because it is retained only for review.
   */
  app.get(
    '/v1/account/export',
    { config: { access: 'account', rateLimit: { max: 3, timeWindow: DAY_MS } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const id = auth.userId;
      const [user] = await db
        .select({
          email: users.email,
          dateOfBirth: users.dateOfBirth,
          country: users.country,
          status: users.status,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.id, id));
      const [profile] = await db.select().from(profiles).where(eq(profiles.userId, id));
      const [contact] = await db
        .select()
        .from(contactPreferences)
        .where(eq(contactPreferences.userId, id));
      const [location] = await db.select().from(locations).where(eq(locations.userId, id));
      const photos = await db
        .select({
          id: media.id,
          purpose: media.purpose,
          status: media.status,
          visibility: media.visibility,
          createdAt: media.createdAt,
        })
        .from(media)
        .where(eq(media.ownerId, id));
      const memberships = await db
        .select({ conversationId: conversationMembers.conversationId })
        .from(conversationMembers)
        .where(eq(conversationMembers.userId, id));
      const conversationIds = memberships.map((m) => m.conversationId);
      const convo = conversationIds.length
        ? await db.select().from(conversations).where(inArray(conversations.id, conversationIds))
        : [];
      const otherIds = convo.map((c) => (c.userA === id ? c.userB : c.userA));
      const nicknames = otherIds.length
        ? await db
            .select({ userId: profiles.userId, nickname: profiles.nickname })
            .from(profiles)
            .where(inArray(profiles.userId, otherIds))
        : [];
      const msgs = conversationIds.length
        ? await db
            .select()
            .from(messages)
            .where(
              and(inArray(messages.conversationId, conversationIds), isNull(messages.removedAt)),
            )
            .orderBy(messages.createdAt)
        : [];
      const checks = await db
        .select({
          check: verificationChecks.check,
          state: verificationChecks.state,
          method: verificationChecks.method,
          submittedAt: verificationChecks.submittedAt,
          decidedAt: verificationChecks.decidedAt,
          expiresAt: verificationChecks.expiresAt,
        })
        .from(verificationChecks)
        .where(eq(verificationChecks.userId, id));
      const madeReports = await db
        .select({
          category: reports.category,
          status: reports.status,
          createdAt: reports.createdAt,
        })
        .from(reports)
        .where(eq(reports.reporterId, id));
      const notices = await db
        .select({
          kind: sanctions.kind,
          notice: sanctions.notice,
          createdAt: sanctions.createdAt,
          reversedAt: sanctions.reversedAt,
        })
        .from(sanctions)
        .where(eq(sanctions.subjectId, id))
        .orderBy(desc(sanctions.createdAt));
      const consents = await db
        .select({
          purpose: consentRecords.purpose,
          granted: consentRecords.granted,
          version: consentRecords.version,
          at: consentRecords.createdAt,
        })
        .from(consentRecords)
        .where(eq(consentRecords.userId, id));
      const [reminder] = await db
        .select()
        .from(healthReminders)
        .where(eq(healthReminders.userId, id));

      const nameOf = (userId: string) =>
        nicknames.find((n) => n.userId === userId)?.nickname ?? 'Former member';
      const document = {
        exportedAt: deps.clock().toISOString(),
        account: user,
        profile: profile
          ? {
              nickname: profile.nickname,
              intents: profile.intents,
              fields: profile.fields,
              interestedInGenders: profile.interestedInGenders,
              preferredAgeMin: profile.preferredAgeMin,
              preferredAgeMax: profile.preferredAgeMax,
              discoverable: profile.discoverable,
            }
          : null,
        contactPreferences: contact ? { ...contact, userId: undefined } : null,
        location: location ? { mode: location.mode, approximateArea: location.cell } : null,
        photos,
        conversations: convo.map((c) => {
          const other = c.userA === id ? c.userB : c.userA;
          return {
            with: nameOf(other),
            startedAt: c.createdAt,
            closedAt: c.closedAt,
            messages: msgs
              .filter(
                (m) =>
                  m.conversationId === c.id && (m.senderId === id || m.delivery === 'delivered'),
              )
              .map((m) => ({
                from: m.senderId === id ? 'you' : nameOf(other),
                kind: m.kind,
                text: m.body,
                sentAt: m.createdAt,
              })),
          };
        }),
        verification: {
          checks,
          note: 'Images and documents submitted for verification are not included. They are deleted after review under the retention policy.',
        },
        reportsYouMade: madeReports,
        moderationNotices: notices,
        consents,
        diary: await readDiary(db, deps.keys, id),
        healthReminder: reminder
          ? {
              intervalDays: reminder.intervalDays,
              nextDueOn: reminder.nextDueOn,
              enabled: reminder.enabled,
            }
          : null,
      };
      return reply
        .header('content-disposition', 'attachment; filename="noodl-export.json"')
        .header('cache-control', 'no-store')
        .send(document);
    },
  );
}
