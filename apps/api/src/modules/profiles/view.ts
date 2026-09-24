import {
  ageFromIso,
  BADGE_LABELS,
  distanceBand,
  type DistanceBand,
  type Intent,
  type VerificationCheck,
  type Visibility,
} from '@noodl/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import {
  contactPreferences,
  locations,
  media,
  profiles,
  users,
  type ProfileFields,
} from '../../db/schema.js';
import { checkSummaries } from '../account/routes.js';
import type { ViewerRelation } from '../relations.js';
import { publicVouches } from '../encounters/vouches.js';

export function canSee(visibility: Visibility, relation: ViewerRelation): boolean {
  if (relation.self) return true;
  switch (visibility) {
    case 'public':
      return true;
    case 'matches':
      return relation.matched;
    case 'chosen':
      return relation.chosen;
    case 'private':
      return false;
  }
}

/** Only the values the viewer may see. Hidden fields are omitted entirely, not nulled. */
export function visibleFields(
  fields: ProfileFields,
  relation: ViewerRelation,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(fields)) {
    if (field && canSee(field.visibility, relation)) out[key] = field.value;
  }
  return out;
}

export interface Badge {
  check: VerificationCheck;
  label: string;
  checkedOn: string;
}

export async function badgesFor(db: Database, userId: string, now: Date): Promise<Badge[]> {
  const checks = await checkSummaries(db, userId, now);
  return checks
    .filter((c) => c.state === 'passed' && c.decidedAt)
    .map((c) => ({
      check: c.check,
      label: BADGE_LABELS[c.check],
      checkedOn: (c.decidedAt as Date).toISOString().slice(0, 10),
    }));
}

export interface PublicProfile {
  id: string;
  nickname: string;
  age: number | null;
  intents: Intent[];
  fields: Record<string, unknown>;
  badges: Badge[];
  distance: DistanceBand | null;
  photos: { id: string }[];
  matched: boolean;
  /** How this person accepts first contact, so the app can explain it before anyone tries. */
  contact: { acceptsRequests: boolean; requiresFacePhoto: boolean; requiresPhotoCheck: boolean };
  /** Accepted vouches, as counts above the display threshold. Empty unless the feature is enabled. */
  vouches: { label: string; count: number }[];
}

/**
 * The single place a profile is shaped for another person. Callers must have
 * already decided the viewer may see this profile at all (not blocked, owner
 * active); this function applies field and photo visibility.
 */
export async function shapeProfile(
  db: Database,
  ownerId: string,
  viewerId: string,
  relation: ViewerRelation,
  now: Date,
  options: { vouches: boolean } = { vouches: false },
): Promise<PublicProfile | null> {
  const [row] = await db
    .select({ profile: profiles, dateOfBirth: users.dateOfBirth })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(eq(profiles.userId, ownerId));
  if (!row) return null;
  const locs = await db
    .select()
    .from(locations)
    .where(inArray(locations.userId, [ownerId, viewerId]));
  const ownerCell = locs.find((l) => l.userId === ownerId);
  const viewerCell = locs.find((l) => l.userId === viewerId);
  const distance =
    ownerCell?.cell &&
    viewerCell?.cell &&
    ownerCell.mode !== 'hidden' &&
    viewerCell.mode !== 'hidden'
      ? distanceBand(viewerCell.cell, ownerCell.cell)
      : null;
  const photoRows = await db
    .select({ id: media.id, visibility: media.visibility })
    .from(media)
    .where(and(eq(media.ownerId, ownerId), eq(media.purpose, 'profile'), eq(media.status, 'ready')))
    .orderBy(asc(media.position));
  const [contact] = await db
    .select()
    .from(contactPreferences)
    .where(eq(contactPreferences.userId, ownerId));
  return {
    id: ownerId,
    nickname: row.profile.nickname,
    age: ageFromIso(row.dateOfBirth, now),
    intents: row.profile.intents,
    fields: visibleFields(row.profile.fields, relation),
    badges: await badgesFor(db, ownerId, now),
    distance,
    photos: photoRows
      .filter((p) => canSee(p.visibility ?? 'private', relation))
      .map((p) => ({ id: p.id })),
    matched: relation.matched,
    vouches: options.vouches ? await publicVouches(db, ownerId) : [],
    contact: {
      acceptsRequests: contact ? contact.firstContact !== 'matches_only' : false,
      requiresFacePhoto: contact?.requireFacePhotoForRequests ?? false,
      requiresPhotoCheck: contact?.firstContact === 'verified_only',
    },
  };
}
