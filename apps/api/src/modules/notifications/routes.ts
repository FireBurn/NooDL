import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pushTokens } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { parse } from '../../lib/validate.js';
import { requireAuth } from '../../plugins/auth.js';

export function notificationRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  /** Registers this device's push token. Replaces any earlier token for the same session. */
  app.put('/v1/notifications/token', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    const { token } = parse(z.object({ token: z.string().trim().min(10).max(300) }), request.body);
    await db
      .insert(pushTokens)
      .values({ sessionId: auth.sessionId, userId: auth.userId, token })
      .onConflictDoUpdate({ target: pushTokens.sessionId, set: { token } });
    return reply.code(204).send();
  });

  app.delete(
    '/v1/notifications/token',
    { config: { access: 'account' } },
    async (request, reply) => {
      const auth = requireAuth(request);
      await db
        .delete(pushTokens)
        .where(and(eq(pushTokens.sessionId, auth.sessionId), eq(pushTokens.userId, auth.userId)));
      return reply.code(204).send();
    },
  );
}
