import {
  ageFromIso,
  DISTANCE_BAND_LABELS,
  INTENT_LABELS,
  mutuallyEligible,
  neighbourhood,
  sharedIntents,
  uuidSchema,
  type Intent,
  type MatchPreferences,
} from '@noodl/shared';
import { and, desc, eq, inArray, ne, notExists, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/client.js';
import { blocks, likes, locations, passes, profiles, users } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { parse } from '../../lib/validate.js';
import { requireAuth } from '../../plugins/auth.js';
import { ensureConversation } from '../messaging/conversations.js';
import { assertProfileVisible } from '../profiles/routes.js';
import { shapeProfile, type PublicProfile } from '../profiles/view.js';
import { isBlockedEitherWay, orderedPair } from '../relations.js';
import { assertMayContact } from '../safety/restrictions.js';

const CANDIDATE_POOL = 200;
const discoveryQuerySchema = z.object({
  mode: z.enum(['nearby', 'anywhere']).default('anywhere'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** Browse by one interest, matched only against interests people show to everyone. */
  interest: z.string().trim().min(1).max(40).optional(),
});

interface PersonRow {
  userId: string;
  intents: Intent[];
  matchGenders: string[];
  interestedInGenders: string[];
  preferredAgeMin: number;
  preferredAgeMax: number;
  dateOfBirth: string;
}

function toPreferences(row: PersonRow, now: Date): MatchPreferences | null {
  const age = ageFromIso(row.dateOfBirth, now);
  if (age === null) return null;
  return {
    intents: row.intents,
    genders: row.matchGenders,
    interestedInGenders: row.interestedInGenders,
    age,
    preferredAgeMin: row.preferredAgeMin,
    preferredAgeMax: row.preferredAgeMax,
  };
}

async function loadPerson(db: Database, userId: string): Promise<PersonRow | null> {
  const [row] = await db
    .select({
      userId: profiles.userId,
      intents: profiles.intents,
      matchGenders: profiles.matchGenders,
      interestedInGenders: profiles.interestedInGenders,
      preferredAgeMin: profiles.preferredAgeMin,
      preferredAgeMax: profiles.preferredAgeMax,
      dateOfBirth: users.dateOfBirth,
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(eq(profiles.userId, userId));
  return row ?? null;
}

/** Hard gate shared by discovery, likes and chat requests. */
export async function areMutuallyEligible(
  db: Database,
  a: string,
  b: string,
  now: Date,
): Promise<boolean> {
  const [pa, pb] = await Promise.all([loadPerson(db, a), loadPerson(db, b)]);
  if (!pa || !pb) return false;
  const prefA = toPreferences(pa, now);
  const prefB = toPreferences(pb, now);
  return prefA !== null && prefB !== null && mutuallyEligible(prefA, prefB);
}

interface Appeal {
  interests: string[];
  hair: string[];
  eyes: string[];
  builds: string[];
}

function lowerSet(values: readonly string[]): Set<string> {
  return new Set(values.map((v) => v.toLowerCase()));
}

/**
 * Plain-language reasons and a score for each suggestion. Both use only what
 * the viewer can already see on the shaped profile, so hidden fields cannot
 * leak through ranking or explanations.
 */
export function rank(
  viewerIntents: Intent[],
  viewerInterests: string[],
  appeal: Appeal,
  candidate: PublicProfile,
  learnt: Record<string, number> = {},
) {
  const reasons: string[] = [];
  const shared = sharedIntents(viewerIntents, candidate.intents);
  if (shared.length > 0) {
    reasons.push(
      `You are both here for ${shared.map((i) => INTENT_LABELS[i].toLowerCase()).join(' and ')}`,
    );
  }
  const theirInterests = Array.isArray(candidate.fields.interests)
    ? (candidate.fields.interests as string[])
    : [];
  const mine = lowerSet(viewerInterests);
  const common = theirInterests.filter((i) => mine.has(i.toLowerCase()));
  if (common.length > 0) reasons.push(`You both like ${common.slice(0, 3).join(', ')}`);

  const appealInterests = lowerSet(appeal.interests);
  const appealingInterests = theirInterests.filter(
    (i) => appealInterests.has(i.toLowerCase()) && !mine.has(i.toLowerCase()),
  );
  const appearance = [
    typeof candidate.fields.hair === 'string' && appeal.hair.includes(candidate.fields.hair),
    typeof candidate.fields.eyes === 'string' && appeal.eyes.includes(candidate.fields.eyes),
    typeof candidate.fields.build === 'string' && appeal.builds.includes(candidate.fields.build),
  ].filter(Boolean).length;
  if (appealingInterests.length > 0 || appearance > 0)
    reasons.push('Matches things you said appeal to you');
  const learntMatches = theirInterests.filter(
    (i) => (learnt[i.toLowerCase()] ?? 0) >= 2 && !mine.has(i.toLowerCase()),
  ).length;
  if (learntMatches > 0) reasons.push('Similar to people you liked');
  if (candidate.distance) reasons.push(DISTANCE_BAND_LABELS[candidate.distance]);

  const distanceBonus =
    candidate.distance === 'nearby' ? 2 : candidate.distance === 'within_10km' ? 1 : 0;
  const score =
    shared.length * 3 +
    common.length * 2 +
    appealingInterests.length +
    appearance +
    learntMatches +
    candidate.badges.length +
    distanceBonus;
  return { reasons, score };
}

const MAX_LEARNT_INTERESTS = 30;

/** Adds the liked person's public interests to the liker's learnt preferences, if they opted in. */
async function learnFromLike(db: Database, likerId: string, likedId: string): Promise<void> {
  const [liker] = await db
    .select({ learning: profiles.learning })
    .from(profiles)
    .where(eq(profiles.userId, likerId));
  if (!liker?.learning.enabled) return;
  const [liked] = await db
    .select({ fields: profiles.fields })
    .from(profiles)
    .where(eq(profiles.userId, likedId));
  const shown = liked?.fields.interests;
  if (!shown || shown.visibility !== 'public') return;
  const counts = { ...liker.learning.interests };
  for (const interest of shown.value) {
    const key = interest.toLowerCase();
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const trimmed = Object.fromEntries(
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_LEARNT_INTERESTS),
  );
  await db
    .update(profiles)
    .set({ learning: { enabled: true, interests: trimmed } })
    .where(eq(profiles.userId, likerId));
}

export function discoveryRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.get('/v1/discovery', async (request) => {
    const auth = requireAuth(request);
    const query = parse(discoveryQuerySchema, request.query);
    const now = deps.clock();
    const viewer = await loadPerson(db, auth.userId);
    if (!viewer) throw errors.conflict('profile_missing', 'Create your profile first.');
    const viewerPrefs = toPreferences(viewer, now);
    if (!viewerPrefs) throw errors.conflict('profile_missing', 'Create your profile first.');
    const [viewerProfile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, auth.userId));
    const viewerInterests = viewerProfile?.fields.interests?.value ?? [];
    const appeal = viewerProfile?.appeal ?? { interests: [], hair: [], eyes: [], builds: [] };
    const learnt = viewerProfile?.learning.enabled ? viewerProfile.learning.interests : {};

    const conditions = [
      ne(profiles.userId, auth.userId),
      eq(users.status, 'active'),
      eq(profiles.discoverable, true),
      sql`${profiles.intents} && ${sql.param(viewer.intents)}::text[]`,
      notExists(
        db
          .select({ one: sql`1` })
          .from(blocks)
          .where(
            or(
              and(eq(blocks.blockerId, auth.userId), eq(blocks.blockedId, profiles.userId)),
              and(eq(blocks.blockedId, auth.userId), eq(blocks.blockerId, profiles.userId)),
            ),
          ),
      ),
      notExists(
        db
          .select({ one: sql`1` })
          .from(passes)
          .where(and(eq(passes.fromUserId, auth.userId), eq(passes.toUserId, profiles.userId))),
      ),
      notExists(
        db
          .select({ one: sql`1` })
          .from(likes)
          .where(and(eq(likes.fromUserId, auth.userId), eq(likes.toUserId, profiles.userId))),
      ),
    ];

    let base = db
      .select({ userId: profiles.userId })
      .from(profiles)
      .innerJoin(users, eq(users.id, profiles.userId))
      .leftJoin(locations, eq(locations.userId, profiles.userId))
      .$dynamic();

    if (query.interest) {
      conditions.push(
        sql`${profiles.fields}->'interests'->>'visibility' = 'public' and exists (
          select 1 from jsonb_array_elements_text(${profiles.fields}->'interests'->'value') as interest
          where lower(interest) = lower(${query.interest}))`,
      );
    }
    if (query.mode === 'nearby') {
      const [own] = await db.select().from(locations).where(eq(locations.userId, auth.userId));
      if (!own?.cell || own.mode === 'hidden') {
        throw errors.conflict(
          'location_needed',
          'Share an approximate location to see people nearby, or browse without location.',
        );
      }
      const areas = neighbourhood(own.cell.slice(0, 4));
      conditions.push(
        ne(locations.mode, 'hidden'),
        inArray(sql`left(${locations.cell}, 4)`, areas),
      );
    } else {
      conditions.push(eq(users.country, auth.country));
    }
    base = base
      .where(and(...conditions))
      .orderBy(desc(users.lastActiveAt))
      .limit(CANDIDATE_POOL);
    const pool = await base;

    const results: (PublicProfile & { reasons: string[]; score: number })[] = [];
    for (const { userId } of pool) {
      const person = await loadPerson(db, userId);
      const prefs = person ? toPreferences(person, now) : null;
      if (!prefs || !mutuallyEligible(viewerPrefs, prefs)) continue;
      const profile = await shapeProfile(
        db,
        userId,
        auth.userId,
        { self: false, matched: false, chosen: false },
        now,
      );
      if (!profile) continue;
      if (query.mode === 'anywhere') profile.distance = null;
      results.push({
        ...profile,
        ...rank(viewer.intents, viewerInterests, appeal, profile, learnt),
      });
    }
    results.sort((x, y) => y.score - x.score);
    return {
      people: results.slice(0, query.limit).map(({ score: _score, ...rest }) => rest),
    };
  });

  app.post(
    '/v1/likes',
    { config: { rateLimit: { max: 200, timeWindow: 24 * 60 * 60 * 1000 } } },
    async (request) => {
      const auth = requireAuth(request);
      const { userId } = parse(z.object({ userId: uuidSchema }), request.body);
      if (userId === auth.userId)
        throw errors.badRequest('self', 'You cannot like yourself here, but we hope you do.');
      await assertProfileVisible(deps, userId, auth.userId);
      const now = deps.clock();
      await assertMayContact(db, auth.userId, now);
      if (!(await areMutuallyEligible(db, auth.userId, userId, now))) throw errors.notFound();
      await learnFromLike(db, auth.userId, userId);
      // Two people liking each other at the same moment must not both miss the other's like, so
      // likes between the same pair are serialised with a transaction-scoped advisory lock.
      const [first, second] = orderedPair(auth.userId, userId);
      const reciprocal = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`like:${first}:${second}`}))`);
        await tx
          .insert(likes)
          .values({ fromUserId: auth.userId, toUserId: userId })
          .onConflictDoNothing();
        const [row] = await tx
          .select()
          .from(likes)
          .where(and(eq(likes.fromUserId, userId), eq(likes.toUserId, auth.userId)));
        return row;
      });
      if (!reciprocal || (await isBlockedEitherWay(db, auth.userId, userId)))
        return { matched: false };
      const conversationId = await ensureConversation(db, auth.userId, userId, 'match');
      deps.events.publish(userId, { type: 'match' });
      await deps.notifier.notify(userId, 'match');
      return { matched: true, conversationId };
    },
  );

  app.post('/v1/passes', async (request, reply) => {
    const auth = requireAuth(request);
    const { userId } = parse(z.object({ userId: uuidSchema }), request.body);
    await db
      .insert(passes)
      .values({ fromUserId: auth.userId, toUserId: userId })
      .onConflictDoNothing();
    return reply.code(204).send();
  });

  app.delete('/v1/passes/last', async (request) => {
    const auth = requireAuth(request);
    const [last] = await db
      .select()
      .from(passes)
      .where(eq(passes.fromUserId, auth.userId))
      .orderBy(desc(passes.createdAt))
      .limit(1);
    if (!last) throw errors.notFound('There is nothing to undo.');
    await db
      .delete(passes)
      .where(and(eq(passes.fromUserId, auth.userId), eq(passes.toUserId, last.toUserId)));
    return { restored: last.toUserId };
  });
}
