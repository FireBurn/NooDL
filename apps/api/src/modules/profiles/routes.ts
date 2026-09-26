import {
  appealPreferencesSchema,
  coarsenGeohash,
  contactPreferencesSchema,
  locationUpdateSchema,
  matchPreferencesSchema,
  profileUpdateSchema,
  uuidSchema,
} from '@noodl/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  chosenViewers,
  contactPreferences,
  locations,
  profiles,
  type ProfileFields,
} from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { MINUTE_MS } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { requireAuth, type AuthContext } from '../../plugins/auth.js';
import {
  isActiveUser,
  isBlockedEitherWay,
  openConversationBetween,
  viewerRelation,
} from '../relations.js';
import { featureEnabled } from '../../lib/features.js';
import { recordConsent } from '../account/consents.js';
import { shapeProfile } from './view.js';

/** Minimum time between changes of a person's own location cell, to limit probing (decision D3). */
export const LOCATION_CHANGE_INTERVAL_MS = 10 * MINUTE_MS;

function assertCanEdit(auth: AuthContext): void {
  if (auth.status === 'banned' || auth.status === 'suspended') {
    throw errors.forbidden(
      `account_${auth.status}`,
      'Your account cannot be changed at the moment.',
    );
  }
}

/**
 * Whether the viewer may see this person's profile at all. Answers with 404
 * rather than 403 so that blocks and hidden profiles are indistinguishable
 * from nonexistent ones.
 */
export async function assertProfileVisible(
  deps: Deps,
  ownerId: string,
  viewerId: string,
): Promise<void> {
  if (ownerId === viewerId) return;
  if (!(await isActiveUser(deps.db, ownerId))) throw errors.notFound();
  if (await isBlockedEitherWay(deps.db, ownerId, viewerId)) throw errors.notFound();
  const [profile] = await deps.db
    .select({ discoverable: profiles.discoverable })
    .from(profiles)
    .where(eq(profiles.userId, ownerId));
  if (!profile) throw errors.notFound();
  if (!profile.discoverable && !(await openConversationBetween(deps.db, ownerId, viewerId)))
    throw errors.notFound();
}

export function profileRoutes(app: FastifyInstance, deps: Deps): void {
  const { db } = deps;

  app.get('/v1/profile', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, auth.userId));
    if (!profile) return { profile: null };
    return {
      profile: {
        nickname: profile.nickname,
        intents: profile.intents,
        fields: profile.fields,
        discoverable: profile.discoverable,
        updatedAt: profile.updatedAt,
      },
    };
  });

  app.put('/v1/profile', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    assertCanEdit(auth);
    const update = parse(profileUpdateSchema, request.body);
    const [existing] = await db.select().from(profiles).where(eq(profiles.userId, auth.userId));
    if (!existing && (!update.nickname || !update.intents)) {
      throw errors.validation({
        ...(update.nickname ? {} : { nickname: 'Choose a nickname' }),
        ...(update.intents ? {} : { intents: 'Choose at least one thing you are here for' }),
      });
    }
    const { nickname, intents, ...fieldUpdates } = update;
    const fields: ProfileFields = {
      ...(existing?.fields ?? {}),
      ...(fieldUpdates as ProfileFields),
    };
    const matchGenders = fields.genders?.value.options ?? [];
    const values = {
      nickname: nickname ?? existing?.nickname ?? '',
      intents: intents ?? existing?.intents ?? [],
      fields,
      matchGenders,
      updatedAt: deps.clock(),
    };
    await db
      .insert(profiles)
      .values({ userId: auth.userId, ...values })
      .onConflictDoUpdate({ target: profiles.userId, set: values });
    return { status: 'saved' };
  });

  app.put('/v1/profile/discoverable', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const { discoverable } = parse(z.object({ discoverable: z.boolean() }), request.body);
    const updated = await db
      .update(profiles)
      .set({ discoverable })
      .where(eq(profiles.userId, auth.userId))
      .returning({ userId: profiles.userId });
    if (updated.length === 0)
      throw errors.conflict('profile_missing', 'Create your profile first.');
    return { discoverable };
  });

  app.get('/v1/preferences/match', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const [p] = await db
      .select({
        interestedInGenders: profiles.interestedInGenders,
        preferredAgeMin: profiles.preferredAgeMin,
        preferredAgeMax: profiles.preferredAgeMax,
      })
      .from(profiles)
      .where(eq(profiles.userId, auth.userId));
    if (!p) throw errors.conflict('profile_missing', 'Create your profile first.');
    return p;
  });

  app.put('/v1/preferences/match', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    assertCanEdit(auth);
    const prefs = parse(matchPreferencesSchema, request.body);
    const updated = await db
      .update(profiles)
      .set({ ...prefs, updatedAt: deps.clock() })
      .where(eq(profiles.userId, auth.userId))
      .returning({ userId: profiles.userId });
    if (updated.length === 0)
      throw errors.conflict('profile_missing', 'Create your profile first.');
    return prefs;
  });

  app.get('/v1/preferences/appeal', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const [p] = await db
      .select({ appeal: profiles.appeal })
      .from(profiles)
      .where(eq(profiles.userId, auth.userId));
    if (!p) throw errors.conflict('profile_missing', 'Create your profile first.');
    return p.appeal;
  });

  app.put('/v1/preferences/appeal', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const appeal = parse(appealPreferencesSchema, request.body);
    const updated = await db
      .update(profiles)
      .set({ appeal })
      .where(eq(profiles.userId, auth.userId))
      .returning({ userId: profiles.userId });
    if (updated.length === 0)
      throw errors.conflict('profile_missing', 'Create your profile first.');
    return appeal;
  });

  /** What NooDL has learnt, shown in full to the person it describes. */
  app.get('/v1/preferences/learning', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const [p] = await db
      .select({ learning: profiles.learning })
      .from(profiles)
      .where(eq(profiles.userId, auth.userId));
    if (!p) throw errors.conflict('profile_missing', 'Create your profile first.');
    return p.learning;
  });

  /** Turning learning off also forgets everything learnt. */
  app.put('/v1/preferences/learning', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const { enabled } = parse(z.object({ enabled: z.boolean() }), request.body);
    const [p] = await db
      .select({ learning: profiles.learning })
      .from(profiles)
      .where(eq(profiles.userId, auth.userId));
    if (!p) throw errors.conflict('profile_missing', 'Create your profile first.');
    const learning = enabled
      ? { enabled: true, interests: p.learning.interests }
      : { enabled: false, interests: {} };
    await db.update(profiles).set({ learning }).where(eq(profiles.userId, auth.userId));
    return learning;
  });

  app.delete('/v1/preferences/learning', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const [p] = await db
      .select({ learning: profiles.learning })
      .from(profiles)
      .where(eq(profiles.userId, auth.userId));
    if (!p) throw errors.conflict('profile_missing', 'Create your profile first.');
    const learning = { enabled: p.learning.enabled, interests: {} };
    await db.update(profiles).set({ learning }).where(eq(profiles.userId, auth.userId));
    return learning;
  });

  app.get('/v1/preferences/contact', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const [p] = await db
      .select()
      .from(contactPreferences)
      .where(eq(contactPreferences.userId, auth.userId));
    if (!p) throw errors.notFound();
    const { userId: _userId, ...rest } = p;
    return rest;
  });

  app.put('/v1/preferences/contact', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const update = parse(contactPreferencesSchema, request.body);
    // Opting in to sexual content happens only where that feature is enabled for this country and platform.
    if (
      update.explicitText === true &&
      !featureEnabled(deps.config, auth.country, auth.platform, 'sexual_content_opt_in')
    ) {
      throw errors.unavailable('not_available_here', 'This setting is not available here.');
    }
    if (
      update.images === 'including_intimate' &&
      !featureEnabled(deps.config, auth.country, auth.platform, 'sexual_content_opt_in')
    ) {
      throw errors.unavailable('not_available_here', 'This setting is not available here.');
    }
    const [row] = await db
      .update(contactPreferences)
      .set(update)
      .where(eq(contactPreferences.userId, auth.userId))
      .returning();
    if (!row) throw errors.notFound();
    if (update.images !== undefined)
      await recordConsent(
        db,
        auth.userId,
        'intimate_images',
        update.images === 'including_intimate',
      );
    if (update.notifications !== undefined)
      await recordConsent(db, auth.userId, 'notifications', update.notifications === 'generic');
    const { userId: _userId, ...rest } = row;
    return rest;
  });

  app.get('/v1/location', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const [row] = await db.select().from(locations).where(eq(locations.userId, auth.userId));
    return row
      ? { mode: row.mode, cell: row.cell, updatedAt: row.updatedAt }
      : { mode: 'hidden', cell: null, updatedAt: null };
  });

  app.put('/v1/location', async (request) => {
    const auth = requireAuth(request);
    const update = parse(locationUpdateSchema, request.body);
    const now = deps.clock();
    const [existing] = await db.select().from(locations).where(eq(locations.userId, auth.userId));
    if (update.mode === 'hidden') {
      // Hiding is always allowed immediately; the stored cell is erased.
      await db
        .insert(locations)
        .values({ userId: auth.userId, mode: 'hidden', cell: null, updatedAt: now })
        .onConflictDoUpdate({
          target: locations.userId,
          set: { mode: 'hidden', cell: null, updatedAt: now },
        });
      await recordConsent(db, auth.userId, 'location', false);
      return { mode: 'hidden', cell: null };
    }
    const cell = coarsenGeohash(update.geohash);
    if (!cell) throw errors.validation({ geohash: 'Location could not be read' });
    const changed = existing?.cell !== cell || existing.mode !== update.mode;
    if (
      changed &&
      existing?.cell &&
      now.getTime() - existing.updatedAt.getTime() < LOCATION_CHANGE_INTERVAL_MS
    ) {
      throw errors.conflict(
        'location_recently_changed',
        'Your location was updated recently. Try again in a few minutes.',
      );
    }
    if (changed) {
      await db
        .insert(locations)
        .values({ userId: auth.userId, mode: update.mode, cell, updatedAt: now })
        .onConflictDoUpdate({
          target: locations.userId,
          set: { mode: update.mode, cell, updatedAt: now },
        });
    }
    await recordConsent(db, auth.userId, 'location', true);
    return { mode: update.mode, cell };
  });

  /** Shows the signed-in person their own profile exactly as a given audience would see it. */
  app.get('/v1/profile/preview', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const { as } = parse(
      z.object({ as: z.enum(['everyone', 'matches', 'chosen']).default('everyone') }),
      request.query,
    );
    const relation = { self: false, matched: as === 'matches', chosen: as === 'chosen' };
    const profile = await shapeProfile(db, auth.userId, auth.userId, relation, deps.clock());
    if (!profile) throw errors.conflict('profile_missing', 'Create your profile first.');
    // Distance to oneself is meaningless.
    return { ...profile, distance: null };
  });

  app.get('/v1/profiles/:id', async (request) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    await assertProfileVisible(deps, id, auth.userId);
    const relation = await viewerRelation(db, id, auth.userId);
    const profile = await shapeProfile(db, id, auth.userId, relation, deps.clock(), {
      vouches: featureEnabled(deps.config, auth.country, auth.platform, 'vouches'),
    });
    if (!profile) throw errors.notFound();
    return profile;
  });

  app.get('/v1/profile/chosen-viewers', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select({ userId: chosenViewers.viewerId, nickname: profiles.nickname })
      .from(chosenViewers)
      .innerJoin(profiles, eq(profiles.userId, chosenViewers.viewerId))
      .where(eq(chosenViewers.ownerId, auth.userId));
    return { viewers: rows };
  });

  app.put('/v1/profile/chosen-viewers/:userId', async (request, reply) => {
    const auth = requireAuth(request);
    const { userId } = parse(z.object({ userId: uuidSchema }), request.params);
    if (userId === auth.userId)
      throw errors.badRequest('self', 'You can always see your own profile.');
    await assertProfileVisible(deps, userId, auth.userId);
    await db
      .insert(chosenViewers)
      .values({ ownerId: auth.userId, viewerId: userId })
      .onConflictDoNothing();
    return reply.code(204).send();
  });

  app.delete(
    '/v1/profile/chosen-viewers/:userId',
    { config: { access: 'account' } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { userId } = parse(z.object({ userId: uuidSchema }), request.params);
      await db
        .delete(chosenViewers)
        .where(and(eq(chosenViewers.ownerId, auth.userId), eq(chosenViewers.viewerId, userId)));
      return reply.code(204).send();
    },
  );
}
