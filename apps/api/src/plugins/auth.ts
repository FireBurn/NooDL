import type { AccountStatus, ClientPlatform } from '@noodl/shared';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sessions, users } from '../db/schema.js';
import type { Deps } from '../deps.js';
import { errors } from '../lib/errors.js';
import { hashToken } from '../lib/tokens.js';
import { MINUTE_MS } from '../lib/time.js';

export const SESSION_COOKIE = 'noodl_session';
export const CSRF_HEADER = 'x-noodl-csrf';
export const PLATFORM_HEADER = 'x-noodl-platform';

/**
 * - `none`: public route.
 * - `account`: any signed-in account that is not deleted (for account
 *   management, verification, appeals, export and deletion).
 * - `active`: the default. Only active, unsuspended accounts may use the service.
 */
export type AccessLevel = 'none' | 'account' | 'active';

export interface AuthContext {
  userId: string;
  sessionId: string;
  status: AccountStatus;
  platform: ClientPlatform;
  country: string;
  dateOfBirth: string;
  viaCookie: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
  interface FastifyContextConfig {
    access?: AccessLevel;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const LAST_SEEN_RESOLUTION_MS = 5 * MINUTE_MS;

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme === 'Bearer' && token ? token : null;
}

export function effectiveStatus(
  status: AccountStatus,
  suspendedUntil: Date | null,
  now: Date,
): AccountStatus {
  if (status === 'suspended' && suspendedUntil && suspendedUntil <= now) return 'active';
  return status;
}

async function resolveAuth(deps: Deps, request: FastifyRequest): Promise<AuthContext | null> {
  const bearer = bearerToken(request);
  const cookie = request.cookies[SESSION_COOKIE];
  const token = bearer ?? cookie;
  if (!token) return null;
  const viaCookie = !bearer;
  if (viaCookie && !SAFE_METHODS.has(request.method) && request.headers[CSRF_HEADER] !== '1') {
    throw errors.forbidden(
      'csrf_header_missing',
      'This request was refused for your security. Please try again.',
    );
  }
  const now = deps.clock();
  const [row] = await deps.db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    )
    .limit(1);
  if (!row || row.user.status === 'deleted') return null;

  const status = effectiveStatus(row.user.status, row.user.suspendedUntil, now);
  if (status !== row.user.status) {
    await deps.db
      .update(users)
      .set({ status, suspendedUntil: null })
      .where(eq(users.id, row.user.id));
  }
  if (now.getTime() - row.session.lastSeenAt.getTime() > LAST_SEEN_RESOLUTION_MS) {
    await deps.db
      .update(sessions)
      .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + deps.config.sessionTtlMs) })
      .where(eq(sessions.id, row.session.id));
    await deps.db.update(users).set({ lastActiveAt: now }).where(eq(users.id, row.user.id));
  }
  return {
    userId: row.user.id,
    sessionId: row.session.id,
    status,
    platform: row.session.platform,
    country: row.user.country,
    dateOfBirth: row.user.dateOfBirth,
    viaCookie,
  };
}

export function registerAuth(app: FastifyInstance, deps: Deps): void {
  app.decorateRequest('auth', null);
  app.addHook('preHandler', async (request: FastifyRequest) => {
    // Unknown routes fall through to the 404 handler rather than asking for sign-in.
    if (!request.routeOptions.url) return;
    const access: AccessLevel = request.routeOptions.config.access ?? 'active';
    request.auth = await resolveAuth(deps, request);
    if (access === 'none') return;
    if (!request.auth) throw errors.unauthenticated();
    if (access === 'active' && request.auth.status !== 'active') {
      throw errors.forbidden(
        `account_${request.auth.status}`,
        request.auth.status === 'pending_email' || request.auth.status === 'pending_verification'
          ? 'Finish setting up your account to use NooDL.'
          : 'Your account cannot use this feature at the moment.',
      );
    }
  });
}

/** The authenticated context; call only from routes whose access level is not `none`. */
export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw errors.unauthenticated();
  return request.auth;
}

export function readPlatform(request: FastifyRequest): ClientPlatform {
  const value = request.headers[PLATFORM_HEADER];
  return value === 'ios' || value === 'android' ? value : 'web';
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  secure: boolean,
  maxAgeMs: number,
): void {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
    maxAge: Math.floor(maxAgeMs / 1000),
  });
}
