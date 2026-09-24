import { randomInt, randomUUID } from 'node:crypto';
import { ACTIVATION_CHECKS, type VerificationCheck } from '@noodl/shared';
import { and, eq, isNull, lte } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { users, verificationChecks, verificationEvidence } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { DAY_MS } from '../../lib/time.js';
import { encryptObject } from '../../services/keys.js';
import { checkSummaries } from '../account/routes.js';

/**
 * Evidence is deleted this long after a decision, or after submission if no
 * decision is made. Provisional: retention is Mike's decision (DECISIONS.md).
 */
export const EVIDENCE_RETENTION_MS = 30 * DAY_MS;
export const UNDECIDED_EVIDENCE_RETENTION_MS = 60 * DAY_MS;

/** How long a passed check stays valid before re-verification. */
export const CHECK_VALIDITY_MS: Record<VerificationCheck, number> = {
  age: 3 * 365 * DAY_MS,
  liveness: 365 * DAY_MS,
  identity: 3 * 365 * DAY_MS,
  photo: 365 * DAY_MS,
};

/**
 * Liveness prompts. Each challenge draws several in random order so that a
 * recording made for one challenge does not satisfy another. Every prompt has
 * an equivalent that does not need head movement, for people who cannot turn
 * or tilt their head.
 */
export const LIVENESS_PROMPTS = [
  {
    id: 'turn_left',
    text: 'Turn your head a little to your left',
    alternative: 'Look towards your left shoulder with your eyes',
  },
  {
    id: 'turn_right',
    text: 'Turn your head a little to your right',
    alternative: 'Look towards your right shoulder with your eyes',
  },
  {
    id: 'look_up',
    text: 'Look up towards the top of the screen',
    alternative: 'Raise your eyebrows',
  },
  { id: 'smile', text: 'Smile', alternative: 'Open your mouth slightly' },
  {
    id: 'close_eyes',
    text: 'Close your eyes for a moment',
    alternative: 'Look down towards the bottom of the screen',
  },
  {
    id: 'hand_wave',
    text: 'Hold one hand up beside your face',
    alternative: 'Tilt your head slightly, or hold still and blink',
  },
] as const;

export const PROMPTS_PER_CHALLENGE = 3;
export const CHALLENGE_TTL_MS = 10 * 60_000;

export function drawPrompts(): string[] {
  const pool = LIVENESS_PROMPTS.map((p) => p.id as string);
  const chosen: string[] = [];
  while (chosen.length < PROMPTS_PER_CHALLENGE) {
    const [picked] = pool.splice(randomInt(pool.length), 1);
    if (picked) chosen.push(picked);
  }
  return chosen;
}

export async function storeEvidence(
  deps: Deps,
  checkId: string,
  kind: typeof verificationEvidence.$inferInsert.kind,
  body: Buffer,
  now: Date,
): Promise<string> {
  const id = randomUUID();
  const { ciphertext, wrappedKey } = await encryptObject(deps.keys, body, `evidence:${id}`);
  const storageKey = `${checkId}/${id}`;
  await deps.storage.put('verification-evidence', storageKey, ciphertext);
  await deps.db.insert(verificationEvidence).values({
    id,
    checkId,
    kind,
    storageKey,
    wrappedKey,
    mimeType: 'image/jpeg',
    deleteAfter: new Date(now.getTime() + UNDECIDED_EVIDENCE_RETENTION_MS),
  });
  return id;
}

/** Moves an account from pending verification to active once every activation check has passed. */
export async function activateIfReady(db: Database, userId: string, now: Date): Promise<boolean> {
  const checks = await checkSummaries(db, userId, now);
  const ready = ACTIVATION_CHECKS.every(
    (c) => checks.find((s) => s.check === c)?.state === 'passed',
  );
  if (!ready) return false;
  const updated = await db
    .update(users)
    .set({ status: 'active' })
    .where(and(eq(users.id, userId), eq(users.status, 'pending_verification')))
    .returning({ id: users.id });
  return updated.length > 0;
}

/** Deletes evidence past its retention date. Run by the worker; safe to run repeatedly. */
export async function deleteExpiredEvidence(deps: Deps): Promise<number> {
  const now = deps.clock();
  const due = await deps.db
    .select()
    .from(verificationEvidence)
    .where(and(isNull(verificationEvidence.deletedAt), lte(verificationEvidence.deleteAfter, now)));
  for (const item of due) {
    await deps.storage.delete('verification-evidence', item.storageKey);
    await deps.db
      .update(verificationEvidence)
      .set({ deletedAt: now, wrappedKey: 'destroyed' })
      .where(eq(verificationEvidence.id, item.id));
  }
  await deps.db
    .update(verificationChecks)
    .set({ assistanceNote: null })
    .where(and(lte(verificationChecks.decidedAt, new Date(now.getTime() - EVIDENCE_RETENTION_MS))));
  return due.length;
}

/** Profile photos changed: a passed photo check no longer describes them. */
export async function expirePhotoCheck(db: Database, userId: string, now: Date): Promise<void> {
  await db
    .update(verificationChecks)
    .set({ expiresAt: now })
    .where(
      and(
        eq(verificationChecks.userId, userId),
        eq(verificationChecks.check, 'photo'),
        eq(verificationChecks.state, 'passed'),
      ),
    );
}
