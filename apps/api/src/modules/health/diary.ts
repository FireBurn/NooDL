import { isoDateSchema, uuidSchema } from '@noodl/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import { diaryEntries } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { featureEnabled } from '../../lib/features.js';
import { isoDate } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { requireAuth, type AuthContext } from '../../plugins/auth.js';
import { decryptObject, encryptObject, type KeyService } from '../../services/keys.js';

const context = (id: string) => `diary:${id}`;

export async function readDiary(db: Database, keys: KeyService, userId: string) {
  const rows = await db
    .select()
    .from(diaryEntries)
    .where(eq(diaryEntries.userId, userId))
    .orderBy(desc(diaryEntries.occurredOn));
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      occurredOn: r.occurredOn,
      note: (
        await decryptObject(
          keys,
          Buffer.from(r.noteCiphertext, 'base64'),
          r.wrappedKey,
          context(r.id),
        )
      ).toString('utf8'),
    })),
  );
}

/**
 * The diary exists only for its owner. It is not linked to other accounts,
 * never feeds matching, badges or notifications, and is not shown to staff.
 * Disabled everywhere until its separate risk review (AGENTS.md).
 */
export function diaryRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, keys } = deps;
  const assertAvailable = (auth: AuthContext) => {
    if (!featureEnabled(deps.config, auth.country, auth.platform, 'encounter_diary')) {
      throw errors.unavailable('not_available_here', 'The private diary is not available yet.');
    }
  };

  app.get('/v1/diary', async (request) => {
    const auth = requireAuth(request);
    assertAvailable(auth);
    return { entries: await readDiary(db, keys, auth.userId) };
  });

  app.post(
    '/v1/diary',
    { config: { rateLimit: { max: 30, timeWindow: 3_600_000 } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      assertAvailable(auth);
      const body = parse(
        z.object({ occurredOn: isoDateSchema, note: z.string().trim().min(1).max(2000) }),
        request.body,
      );
      if (body.occurredOn > isoDate(deps.clock()))
        throw errors.validation({ occurredOn: 'Choose today or an earlier date' });
      const id = crypto.randomUUID();
      const { ciphertext, wrappedKey } = await encryptObject(
        keys,
        Buffer.from(body.note, 'utf8'),
        context(id),
      );
      await db
        .insert(diaryEntries)
        .values({
          id,
          userId: auth.userId,
          occurredOn: body.occurredOn,
          noteCiphertext: ciphertext.toString('base64'),
          wrappedKey,
        });
      return reply.code(201).send({ id, occurredOn: body.occurredOn, note: body.note });
    },
  );

  app.delete('/v1/diary/:id', async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const removed = await db
      .delete(diaryEntries)
      .where(and(eq(diaryEntries.id, id), eq(diaryEntries.userId, auth.userId)))
      .returning({ id: diaryEntries.id });
    if (removed.length === 0) throw errors.notFound();
    return reply.code(204).send();
  });
}
