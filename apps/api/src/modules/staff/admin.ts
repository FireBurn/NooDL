import { STAFF_ROLES, uuidSchema } from '@noodl/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import * as OTPAuth from 'otpauth';
import { z } from 'zod';
import { staff, staffSessions } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { hashPassword } from '../../lib/passwords.js';
import { parse } from '../../lib/validate.js';
import { audit, requireStaff, sealTotpSecret, staffGuard, totpFor } from './auth.js';

const roles = z.array(z.enum(STAFF_ROLES)).min(1).max(STAFF_ROLES.length);

/** Staff management, for administrators only. Administrators cannot see evidence (no evidence routes accept their role). */
export function staffAdminRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;
  const admin = {
    preHandler: staffGuard(deps, ['administrator']),
    config: { access: 'none' as const },
  };

  app.get('/staff/v1/staff', admin, async (request) => {
    const s = requireStaff(request);
    const rows = await db
      .select({
        id: staff.id,
        email: staff.email,
        displayName: staff.displayName,
        roles: staff.roles,
        createdAt: staff.createdAt,
        disabledAt: staff.disabledAt,
      })
      .from(staff)
      .orderBy(asc(staff.createdAt));
    await audit(db, s.staffId, 'list_staff', 'staff', null);
    return { staff: rows };
  });

  /**
   * Creates a staff account. The password and TOTP enrolment link are shown
   * once, to be passed to the new member of staff over a secure channel.
   */
  app.post('/staff/v1/staff', admin, async (request, reply) => {
    const s = requireStaff(request);
    const body = parse(
      z.object({
        email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
        displayName: z.string().trim().min(2).max(60),
        roles,
        password: z.string().min(16).max(128),
      }),
      request.body,
    );
    const secret = new OTPAuth.Secret({ size: 20 }).base32;
    const inserted = await db
      .insert(staff)
      .values({
        email: body.email,
        displayName: body.displayName,
        passwordHash: await hashPassword(body.password),
        totpSecret: await sealTotpSecret(deps.keys, secret),
        roles: body.roles,
      })
      .onConflictDoNothing()
      .returning({ id: staff.id });
    const created = inserted[0];
    if (!created)
      throw errors.conflict('staff_exists', 'There is already a staff account with that email.');
    await audit(db, s.staffId, 'create_staff', 'staff', created.id, {
      roles: body.roles.join(','),
    });
    return reply
      .code(201)
      .send({ id: created.id, totpEnrolment: totpFor(secret, body.email).toString() });
  });

  app.put('/staff/v1/staff/:id/roles', admin, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const body = parse(z.object({ roles }), request.body);
    if (id === s.staffId && !body.roles.includes('administrator')) {
      throw errors.conflict('last_admin_guard', 'You cannot remove your own administrator role.');
    }
    const [row] = await db
      .update(staff)
      .set({ roles: body.roles })
      .where(eq(staff.id, id))
      .returning({ id: staff.id });
    if (!row) throw errors.notFound();
    // Roles are reread on every request; sessions are also revoked so the change is unmistakable to the person.
    await db
      .update(staffSessions)
      .set({ revokedAt: deps.clock() })
      .where(and(eq(staffSessions.staffId, id), isNull(staffSessions.revokedAt)));
    await audit(db, s.staffId, 'change_staff_roles', 'staff', id, { roles: body.roles.join(',') });
    return { roles: body.roles };
  });

  app.post('/staff/v1/staff/:id/disable', admin, async (request) => {
    const s = requireStaff(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    if (id === s.staffId)
      throw errors.conflict('self_disable', 'You cannot disable your own account.');
    const now = deps.clock();
    const [row] = await db
      .update(staff)
      .set({ disabledAt: now })
      .where(and(eq(staff.id, id), isNull(staff.disabledAt)))
      .returning({ id: staff.id });
    if (!row) throw errors.notFound();
    await db
      .update(staffSessions)
      .set({ revokedAt: now })
      .where(and(eq(staffSessions.staffId, id), isNull(staffSessions.revokedAt)));
    await audit(db, s.staffId, 'disable_staff', 'staff', id);
    return { disabled: true };
  });
}
