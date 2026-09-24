import {
  DISCREET_REMINDER_LABEL,
  healthServicesFor,
  isoDateSchema,
  REMINDER_INTERVAL_MAX_DAYS,
  REMINDER_INTERVAL_MIN_DAYS,
} from '@noodl/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { healthReminders } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { featureEnabled } from '../../lib/features.js';
import { errors } from '../../lib/errors.js';
import { isoDate } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { requireAuth, type AuthContext } from '../../plugins/auth.js';
import { recordConsent } from '../account/consents.js';

const reminderSchema = z.object({
  enabled: z.boolean(),
  intervalDays: z.number().int().min(REMINDER_INTERVAL_MIN_DAYS).max(REMINDER_INTERVAL_MAX_DAYS),
  nextDueOn: isoDateSchema,
  label: z.string().trim().min(1).max(40).default(DISCREET_REMINDER_LABEL),
});

function assertAvailable(deps: Deps, auth: AuthContext): void {
  if (!featureEnabled(deps.config, auth.country, auth.platform, 'health_reminders')) {
    throw errors.unavailable('not_available_here', 'Health reminders are not available here yet.');
  }
}

/**
 * Health data lives only here. No other module reads it: not discovery,
 * profiles, badges, notifications about other people or advertising.
 */
export function healthRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.get('/v1/health/services', async (request) => {
    const auth = requireAuth(request);
    return { services: healthServicesFor(auth.country) };
  });

  app.get('/v1/health/reminder', async (request) => {
    const auth = requireAuth(request);
    assertAvailable(deps, auth);
    const [row] = await db
      .select()
      .from(healthReminders)
      .where(eq(healthReminders.userId, auth.userId));
    return {
      reminder: row
        ? {
            enabled: row.enabled,
            intervalDays: row.intervalDays,
            nextDueOn: row.nextDueOn,
            label: row.label,
          }
        : null,
    };
  });

  app.put('/v1/health/reminder', async (request) => {
    const auth = requireAuth(request);
    assertAvailable(deps, auth);
    const body = parse(reminderSchema, request.body);
    if (body.nextDueOn < isoDate(deps.clock()))
      throw errors.validation({ nextDueOn: 'Choose today or a later date' });
    const values = { ...body, updatedAt: deps.clock() };
    await db
      .insert(healthReminders)
      .values({ userId: auth.userId, ...values })
      .onConflictDoUpdate({ target: healthReminders.userId, set: values });
    await recordConsent(db, auth.userId, 'health_reminders', true);
    return { reminder: body };
  });

  /** Removes the reminder entirely rather than disabling it. */
  app.delete('/v1/health/reminder', async (request, reply) => {
    const auth = requireAuth(request);
    await db.delete(healthReminders).where(eq(healthReminders.userId, auth.userId));
    await recordConsent(db, auth.userId, 'health_reminders', false);
    return reply.code(204).send();
  });
}
