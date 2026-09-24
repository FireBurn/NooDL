import type { StaffRole } from '@noodl/shared';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import * as OTPAuth from 'otpauth';
import type { Database } from '../../db/client.js';
import { auditLog, staff, staffSessions } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { decryptObject, encryptObject, type KeyService } from '../../services/keys.js';
import { hashToken } from '../../lib/tokens.js';

export const STAFF_COOKIE = 'noodl_staff';
export const STAFF_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export interface StaffContext {
  staffId: string;
  roles: StaffRole[];
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    staff: StaffContext | null;
  }
}

const TOTP_CONTEXT = 'staff-totp';

export async function sealTotpSecret(keys: KeyService, secret: string): Promise<string> {
  const { ciphertext, wrappedKey } = await encryptObject(keys, Buffer.from(secret), TOTP_CONTEXT);
  return `${wrappedKey}:${ciphertext.toString('base64')}`;
}

async function openTotpSecret(keys: KeyService, sealed: string): Promise<string> {
  const index = sealed.lastIndexOf(':');
  if (index < 0) throw new Error('Malformed sealed TOTP secret');
  const plain = await decryptObject(
    keys,
    Buffer.from(sealed.slice(index + 1), 'base64'),
    sealed.slice(0, index),
    TOTP_CONTEXT,
  );
  return plain.toString('utf8');
}

export function totpFor(secret: string, label: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: 'NooDL staff',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
}

const TOTP_PERIOD_S = 30;

/** Returns the time step the code belongs to, or null if it is wrong or already used. */
export async function verifyStaffTotp(
  keys: KeyService,
  sealed: string,
  code: string,
  email: string,
  now: Date,
  lastStep: number | null,
): Promise<number | null> {
  const secret = await openTotpSecret(keys, sealed);
  const delta = totpFor(secret, email).validate({
    token: code,
    timestamp: now.getTime(),
    window: 1,
  });
  if (delta === null) return null;
  const step = Math.floor(now.getTime() / 1000 / TOTP_PERIOD_S) + delta;
  if (lastStep !== null && step <= lastStep) return null;
  return step;
}

/** Records a staff read or action. `detail` must never contain message text, evidence or personal data. */
export async function audit(
  db: Database,
  staffId: string | null,
  action: string,
  targetType: string,
  targetId: string | null,
  detail: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  await db.insert(auditLog).values({ staffId, action, targetType, targetId, detail });
}

async function resolveStaff(deps: Deps, request: FastifyRequest): Promise<StaffContext | null> {
  const header = request.headers.authorization;
  const bearer = header?.startsWith('Staff ') ? header.slice('Staff '.length) : null;
  const cookie = request.cookies[STAFF_COOKIE];
  const token = bearer ?? cookie;
  if (!token) return null;
  if (
    !bearer &&
    !['GET', 'HEAD'].includes(request.method) &&
    request.headers['x-noodl-csrf'] !== '1'
  ) {
    throw errors.forbidden('csrf_header_missing', 'This request was refused for your security.');
  }
  const [row] = await deps.db
    .select({ session: staffSessions, member: staff })
    .from(staffSessions)
    .innerJoin(staff, eq(staff.id, staffSessions.staffId))
    .where(
      and(
        eq(staffSessions.tokenHash, hashToken(token)),
        isNull(staffSessions.revokedAt),
        gt(staffSessions.expiresAt, deps.clock()),
        isNull(staff.disabledAt),
      ),
    );
  if (!row) return null;
  return { staffId: row.member.id, roles: row.member.roles, sessionId: row.session.id };
}

/**
 * Route guard for the staff API. `roles` lists any role that grants access;
 * administrators do not implicitly hold other roles, so that access to
 * evidence stays explicit.
 */
export function staffGuard(deps: Deps, roles: readonly StaffRole[]) {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const context = await resolveStaff(deps, request);
    if (!context) throw errors.unauthenticated();
    if (!context.roles.some((r) => roles.includes(r))) throw errors.forbidden();
    request.staff = context;
  };
}

export function requireStaff(request: FastifyRequest): StaffContext {
  if (!request.staff) throw errors.unauthenticated();
  return request.staff;
}
