import {
  ageFromIso,
  changePasswordRequestSchema,
  confirmEmailRequestSchema,
  isCountryOpen,
  loginRequestSchema,
  minimumAgeFor,
  registerRequestSchema,
  requestPasswordResetSchema,
  resetPasswordRequestSchema,
} from '@noodl/shared';
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import {
  accountTokens,
  contactPreferences,
  restrictedIdentifiers,
  sessions,
  users,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { recordConsent, TERMS_VERSION } from '../account/consents.js';
import { assertSwitchedOn } from '../../lib/features.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../../lib/passwords.js';
import { addMs, HOUR_MS, MINUTE_MS } from '../../lib/time.js';
import { hashToken, identifierHash, randomToken } from '../../lib/tokens.js';
import { parse } from '../../lib/validate.js';
import { readPlatform, requireAuth, SESSION_COOKIE, setSessionCookie } from '../../plugins/auth.js';

const EMAIL_TOKEN_TTL_MS = 24 * HOUR_MS;
const RESET_TOKEN_TTL_MS = 30 * MINUTE_MS;

export async function issueAccountToken(
  db: Database,
  userId: string,
  purpose: 'confirm_email' | 'reset_password',
  now: Date,
): Promise<string> {
  // Only the newest token of each purpose is valid.
  await db
    .update(accountTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(accountTokens.userId, userId),
        eq(accountTokens.purpose, purpose),
        isNull(accountTokens.usedAt),
      ),
    );
  const token = randomToken();
  await db.insert(accountTokens).values({
    userId,
    purpose,
    tokenHash: hashToken(token),
    expiresAt: addMs(now, purpose === 'confirm_email' ? EMAIL_TOKEN_TTL_MS : RESET_TOKEN_TTL_MS),
  });
  return token;
}

/** Marks a token used and returns its user, atomically, so a token cannot be redeemed twice. */
async function redeemAccountToken(
  db: Database,
  token: string,
  purpose: 'confirm_email' | 'reset_password',
  now: Date,
): Promise<string | null> {
  const [row] = await db
    .update(accountTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(accountTokens.tokenHash, hashToken(token)),
        eq(accountTokens.purpose, purpose),
        isNull(accountTokens.usedAt),
        gt(accountTokens.expiresAt, now),
      ),
    )
    .returning({ userId: accountTokens.userId });
  return row?.userId ?? null;
}

export async function createSession(
  deps: Deps,
  userId: string,
  platform: 'ios' | 'android' | 'web',
  deviceLabel: string | undefined,
): Promise<{ token: string; sessionId: string }> {
  const now = deps.clock();
  const token = randomToken();
  const [row] = await deps.db
    .insert(sessions)
    .values({
      userId,
      tokenHash: hashToken(token),
      platform,
      deviceLabel: deviceLabel ?? null,
      expiresAt: addMs(now, deps.config.sessionTtlMs),
      lastSeenAt: now,
    })
    .returning({ id: sessions.id });
  if (!row) throw new Error('Session insert returned no row');
  return { token, sessionId: row.id };
}

export async function revokeAllSessions(
  db: Database,
  userId: string,
  now: Date,
  exceptSessionId?: string,
) {
  const conditions = [eq(sessions.userId, userId), isNull(sessions.revokedAt)];
  if (exceptSessionId) conditions.push(ne(sessions.id, exceptSessionId));
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(...conditions));
}

const AUTH_RATE_LIMIT = { max: 10, timeWindow: 15 * MINUTE_MS };

export function authRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, mailer, config } = deps;
  const link = (path: string, token: string) => `${config.webAppUrl}/${path}#token=${token}`;

  app.post(
    '/v1/auth/register',
    { config: { access: 'none', rateLimit: { max: 5, timeWindow: HOUR_MS } } },
    async (request, reply) => {
      assertSwitchedOn(config, 'registration');
      const body = parse(registerRequestSchema, request.body);
      const now = deps.clock();
      if (!isCountryOpen(body.country, config.allowDevelopmentCountries)) {
        throw errors.unavailable(
          'country_unavailable',
          'NooDL is not available in your country yet.',
        );
      }
      const age = ageFromIso(body.dateOfBirth, now);
      if (age === null || age < minimumAgeFor(body.country)) {
        // Nothing is stored for refused sign-ups.
        throw errors.forbidden(
          'age_requirement',
          'NooDL is only for adults. You must be 18 or over to join.',
        );
      }
      if (age > 120) throw errors.validation({ dateOfBirth: 'Check your date of birth' });

      const [restricted] = await db
        .select()
        .from(restrictedIdentifiers)
        .where(
          eq(
            restrictedIdentifiers.identifierHash,
            identifierHash(config.keyEncryptionKey, body.email),
          ),
        );
      if (restricted) return reply.code(202).send({ status: 'check_email' });

      const passwordHash = await hashPassword(body.password);
      const inserted = await db
        .insert(users)
        .values({
          email: body.email,
          passwordHash,
          dateOfBirth: body.dateOfBirth,
          country: body.country,
        })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id });
      const created = inserted[0];
      if (created) {
        await db.insert(contactPreferences).values({ userId: created.id });
        await recordConsent(db, created.id, 'terms', true, TERMS_VERSION);
        const token = await issueAccountToken(db, created.id, 'confirm_email', now);
        await mailer.send({
          to: body.email,
          subject: 'Confirm your email for NooDL',
          text: `Confirm your email address to continue setting up NooDL:\n\n${link('confirm-email', token)}\n\nThe link works for 24 hours. If you did not sign up, you can ignore this email.`,
        });
      } else {
        // Same response as a new sign-up so the form cannot be used to discover accounts.
        await mailer.send({
          to: body.email,
          subject: 'Someone tried to sign up to NooDL with your email',
          text: 'Someone tried to create a NooDL account with this email address, which already has an account. If this was you, sign in or reset your password. If not, you do not need to do anything.',
        });
      }
      return reply.code(202).send({ status: 'check_email' });
    },
  );

  app.post(
    '/v1/auth/login',
    { config: { access: 'none', rateLimit: AUTH_RATE_LIMIT } },
    async (request, reply) => {
      const body = parse(loginRequestSchema, request.body);
      const [user] = await db.select().from(users).where(eq(users.email, body.email)).limit(1);
      if (!user || user.status === 'deleted') {
        await burnPasswordCheck(body.password);
        throw errors.badRequest('invalid_credentials', 'That email and password do not match.');
      }
      if (!(await verifyPassword(user.passwordHash, body.password))) {
        throw errors.badRequest('invalid_credentials', 'That email and password do not match.');
      }
      const platform = readPlatform(request);
      const { token } = await createSession(deps, user.id, platform, body.deviceLabel);
      await db.update(users).set({ lastActiveAt: deps.clock() }).where(eq(users.id, user.id));
      if (platform === 'web') {
        setSessionCookie(reply, token, config.env === 'production', config.sessionTtlMs);
        return { status: user.status };
      }
      return { status: user.status, token };
    },
  );

  app.post('/v1/auth/logout', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    await db
      .update(sessions)
      .set({ revokedAt: deps.clock() })
      .where(eq(sessions.id, auth.sessionId));
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.post(
    '/v1/auth/logout-everywhere',
    { config: { access: 'account' } },
    async (request, reply) => {
      const auth = requireAuth(request);
      await revokeAllSessions(db, auth.userId, deps.clock());
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.code(204).send();
    },
  );

  app.get('/v1/auth/sessions', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select({
        id: sessions.id,
        deviceLabel: sessions.deviceLabel,
        platform: sessions.platform,
        createdAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, auth.userId),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, deps.clock()),
        ),
      )
      .orderBy(desc(sessions.lastSeenAt));
    return { sessions: rows.map((s) => ({ ...s, current: s.id === auth.sessionId })) };
  });

  app.delete('/v1/auth/sessions/:id', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: z.uuid() }), request.params);
    const revoked = await db
      .update(sessions)
      .set({ revokedAt: deps.clock() })
      .where(and(eq(sessions.id, id), eq(sessions.userId, auth.userId), isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });
    if (revoked.length === 0) throw errors.notFound();
    return reply.code(204).send();
  });

  app.post(
    '/v1/auth/confirm-email',
    { config: { access: 'none', rateLimit: AUTH_RATE_LIMIT } },
    async (request) => {
      const { token } = parse(confirmEmailRequestSchema, request.body);
      const now = deps.clock();
      const userId = await redeemAccountToken(db, token, 'confirm_email', now);
      if (!userId)
        throw errors.badRequest('invalid_token', 'This link has expired or has already been used.');
      await db
        .update(users)
        .set({ emailConfirmedAt: now, status: 'pending_verification' })
        .where(and(eq(users.id, userId), eq(users.status, 'pending_email')));
      return { status: 'confirmed' };
    },
  );

  app.post(
    '/v1/auth/resend-confirmation',
    { config: { access: 'account', rateLimit: { max: 3, timeWindow: HOUR_MS } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      if (auth.status !== 'pending_email')
        throw errors.conflict('already_confirmed', 'Your email is already confirmed.');
      const [user] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, auth.userId));
      if (!user) throw errors.unauthenticated();
      const token = await issueAccountToken(db, auth.userId, 'confirm_email', deps.clock());
      await mailer.send({
        to: user.email,
        subject: 'Confirm your email for NooDL',
        text: `Confirm your email address to continue setting up NooDL:\n\n${link('confirm-email', token)}\n\nThe link works for 24 hours.`,
      });
      return reply.code(202).send({ status: 'sent' });
    },
  );

  app.post(
    '/v1/auth/password-reset',
    { config: { access: 'none', rateLimit: { max: 5, timeWindow: HOUR_MS } } },
    async (request, reply) => {
      const { email } = parse(requestPasswordResetSchema, request.body);
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (user && user.status !== 'deleted') {
        const token = await issueAccountToken(db, user.id, 'reset_password', deps.clock());
        await mailer.send({
          to: email,
          subject: 'Reset your NooDL password',
          text: `Use this link to choose a new password:\n\n${link('reset-password', token)}\n\nIt works for 30 minutes and signs you out everywhere. If you did not ask for this, you can ignore this email.`,
        });
      }
      return reply.code(202).send({ status: 'check_email' });
    },
  );

  app.post(
    '/v1/auth/password-reset/confirm',
    { config: { access: 'none', rateLimit: AUTH_RATE_LIMIT } },
    async (request) => {
      const body = parse(resetPasswordRequestSchema, request.body);
      const now = deps.clock();
      const userId = await redeemAccountToken(db, body.token, 'reset_password', now);
      if (!userId)
        throw errors.badRequest('invalid_token', 'This link has expired or has already been used.');
      await db
        .update(users)
        .set({ passwordHash: await hashPassword(body.password) })
        .where(eq(users.id, userId));
      await revokeAllSessions(db, userId, now);
      return { status: 'password_changed' };
    },
  );

  app.post(
    '/v1/auth/password',
    { config: { access: 'account', rateLimit: AUTH_RATE_LIMIT } },
    async (request) => {
      const auth = requireAuth(request);
      const body = parse(changePasswordRequestSchema, request.body);
      const [user] = await db.select().from(users).where(eq(users.id, auth.userId));
      if (!user || !(await verifyPassword(user.passwordHash, body.currentPassword))) {
        throw errors.validation({ currentPassword: 'Your current password is not correct' });
      }
      await db
        .update(users)
        .set({ passwordHash: await hashPassword(body.newPassword) })
        .where(eq(users.id, auth.userId));
      await revokeAllSessions(db, auth.userId, deps.clock(), auth.sessionId);
      return { status: 'password_changed' };
    },
  );
}
