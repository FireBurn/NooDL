import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { devOutbox } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { parse } from '../../lib/validate.js';

/**
 * Development-only helpers. Registered only when APP_ENV is not production,
 * so the local app can show emails that would otherwise need a mail provider.
 */
export function devRoutes(app: FastifyInstance, deps: Deps): void {
  // Only when mail goes to the development outbox, and never in production.
  if (deps.config.env === 'production' || deps.config.smtpUrl) return;
  app.get('/dev/outbox', { config: { access: 'none' } }, async (request) => {
    const { to } = parse(z.object({ to: z.string().max(254).optional() }), request.query);
    const query = deps.db.select().from(devOutbox).orderBy(desc(devOutbox.createdAt)).limit(20);
    const rows = to ? await query.where(eq(devOutbox.recipient, to.toLowerCase())) : await query;
    return { messages: rows };
  });
}
