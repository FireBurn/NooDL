import {
  isNonSexualContext,
  uuidSchema,
  VOUCH_DISPLAY_THRESHOLD,
  VOUCH_KINDS,
  VOUCH_LABELS,
} from '@noodl/shared';
import { and, count, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import { encounterStages, profiles, vouches } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { featureEnabled } from '../../lib/features.js';
import { parse } from '../../lib/validate.js';
import { requireAuth, type AuthContext } from '../../plugins/auth.js';
import { membershipFor } from '../messaging/routes.js';

/** Public vouch counts for a profile: accepted vouches only, grouped, and only at or above the threshold. */
export async function publicVouches(
  db: Database,
  subjectId: string,
): Promise<{ label: string; count: number }[]> {
  const rows = await db
    .select({ kind: vouches.kind, interest: vouches.interest, n: count() })
    .from(vouches)
    .where(and(eq(vouches.subjectId, subjectId), eq(vouches.status, 'accepted')))
    .groupBy(vouches.kind, vouches.interest);
  return rows
    .filter((r) => r.n >= VOUCH_DISPLAY_THRESHOLD)
    .map((r) => ({
      label:
        r.kind === 'shared_interest' && r.interest
          ? `Great to share ${r.interest} with`
          : VOUCH_LABELS[r.kind],
      count: r.n,
    }));
}

export function vouchRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;
  const assertAvailable = (auth: AuthContext) => {
    if (!featureEnabled(deps.config, auth.country, auth.platform, 'vouches')) {
      throw errors.unavailable('not_available_here', 'Vouches are not available yet.');
    }
  };

  app.post('/v1/conversations/:id/vouches', async (request, reply) => {
    const auth = requireAuth(request);
    assertAvailable(auth);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const body = parse(
      z.object({
        kind: z.enum(VOUCH_KINDS),
        interest: z.string().trim().min(1).max(40).optional(),
      }),
      request.body,
    );
    const m = await membershipFor(db, id, auth.userId);
    const [mine, theirs] = await Promise.all([
      db
        .select({ intents: profiles.intents })
        .from(profiles)
        .where(eq(profiles.userId, auth.userId)),
      db
        .select({ intents: profiles.intents, fields: profiles.fields })
        .from(profiles)
        .where(eq(profiles.userId, m.otherId)),
    ]);
    // Only friendship and chat connections, so a vouch can never hint at a date or a hookup.
    if (!isNonSexualContext(mine[0]?.intents ?? [], theirs[0]?.intents ?? [])) {
      throw errors.conflict(
        'not_friendship',
        'Vouches are only for friendship and chat connections.',
      );
    }
    const [stage] = await db
      .select()
      .from(encounterStages)
      .where(and(eq(encounterStages.conversationId, id), eq(encounterStages.stage, 'met')));
    if (!stage?.aConfirmedAt || !stage.bConfirmedAt) {
      throw errors.forbidden(
        'not_met',
        'You can vouch for someone after you have both confirmed you met.',
      );
    }
    let interest: string | null = null;
    if (body.kind === 'shared_interest') {
      const shown = theirs[0]?.fields.interests;
      const publicInterests = shown?.visibility === 'public' ? shown.value : [];
      interest =
        publicInterests.find((i) => i.toLowerCase() === body.interest?.toLowerCase()) ?? null;
      if (!interest)
        throw errors.validation({
          interest: 'Choose one of the interests they show on their profile',
        });
    }
    const inserted = await db
      .insert(vouches)
      .values({
        stageId: stage.id,
        authorId: auth.userId,
        subjectId: m.otherId,
        kind: body.kind,
        interest,
      })
      .onConflictDoNothing()
      .returning({ id: vouches.id });
    if (inserted.length === 0)
      throw errors.conflict('already_vouched', 'You have already given this vouch.');
    return reply.code(201).send({ status: 'pending' });
  });

  /** Vouches others have offered me. Authors are shown to the subject so they can decide; never to anyone else. */
  app.get('/v1/vouches', async (request) => {
    const auth = requireAuth(request);
    assertAvailable(auth);
    const rows = await db
      .select({
        id: vouches.id,
        kind: vouches.kind,
        interest: vouches.interest,
        status: vouches.status,
        nickname: profiles.nickname,
        createdAt: vouches.createdAt,
      })
      .from(vouches)
      .leftJoin(profiles, eq(profiles.userId, vouches.authorId))
      .where(eq(vouches.subjectId, auth.userId))
      .orderBy(desc(vouches.createdAt));
    return { vouches: rows, shown: await publicVouches(db, auth.userId) };
  });

  app.put('/v1/vouches/:id', async (request) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const { status } = parse(z.object({ status: z.enum(['accepted', 'hidden']) }), request.body);
    const [row] = await db
      .update(vouches)
      .set({ status })
      .where(and(eq(vouches.id, id), eq(vouches.subjectId, auth.userId)))
      .returning({ id: vouches.id });
    if (!row) throw errors.notFound();
    return { status };
  });

  /** The author can withdraw a vouch at any time. */
  app.delete('/v1/vouches/:id', async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const removed = await db
      .delete(vouches)
      .where(and(eq(vouches.id, id), eq(vouches.authorId, auth.userId)))
      .returning({ id: vouches.id });
    if (removed.length === 0) throw errors.notFound();
    return reply.code(204).send();
  });
}
