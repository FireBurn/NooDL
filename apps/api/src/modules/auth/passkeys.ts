import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { passkeys, users, webauthnChallenges } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { MINUTE_MS } from '../../lib/time.js';
import { parse } from '../../lib/validate.js';
import { readPlatform, requireAuth, setSessionCookie } from '../../plugins/auth.js';
import { createSession } from './routes.js';

const CHALLENGE_TTL_MS = 5 * MINUTE_MS;
const MAX_PASSKEYS = 10;

/** The browser returns a JSON object whose shape SimpleWebAuthn validates; here it is only size-checked. */
const credentialJson = z
  .record(z.string(), z.unknown())
  .refine((v) => JSON.stringify(v).length < 16_000, 'Too large');

export function passkeyRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, config } = deps;
  const rpID = config.webauthnRpId;
  const origins = config.webOrigins;

  async function takeChallenge(id: string, purpose: 'register' | 'login', userId: string | null) {
    const now = deps.clock();
    const conditions = [
      eq(webauthnChallenges.id, id),
      eq(webauthnChallenges.purpose, purpose),
      isNull(webauthnChallenges.usedAt),
      gt(webauthnChallenges.expiresAt, now),
    ];
    if (userId) conditions.push(eq(webauthnChallenges.userId, userId));
    const [row] = await db
      .update(webauthnChallenges)
      .set({ usedAt: now })
      .where(and(...conditions))
      .returning();
    if (!row)
      throw errors.badRequest(
        'challenge_invalid',
        'This passkey request has expired. Please try again.',
      );
    return row.challenge;
  }

  app.post(
    '/v1/auth/passkeys/register/options',
    { config: { access: 'account' } },
    async (request) => {
      const auth = requireAuth(request);
      const [user] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, auth.userId));
      const existing = await db
        .select({ id: passkeys.id, transports: passkeys.transports })
        .from(passkeys)
        .where(eq(passkeys.userId, auth.userId));
      if (existing.length >= MAX_PASSKEYS)
        throw errors.conflict('too_many_passkeys', `You can have up to ${MAX_PASSKEYS} passkeys.`);
      const options = await generateRegistrationOptions({
        rpName: 'NooDL',
        rpID,
        userName: user?.email ?? 'NooDL account',
        userID: new TextEncoder().encode(auth.userId),
        attestationType: 'none',
        excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports as never })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      const [row] = await db
        .insert(webauthnChallenges)
        .values({
          userId: auth.userId,
          purpose: 'register',
          challenge: options.challenge,
          expiresAt: new Date(deps.clock().getTime() + CHALLENGE_TTL_MS),
        })
        .returning({ id: webauthnChallenges.id });
      return { challengeId: row?.id, options };
    },
  );

  app.post(
    '/v1/auth/passkeys/register/verify',
    { config: { access: 'account' } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const body = parse(
        z.object({
          challengeId: z.uuid(),
          response: credentialJson,
          label: z.string().trim().min(1).max(40).default('Passkey'),
        }),
        request.body,
      );
      const expectedChallenge = await takeChallenge(body.challengeId, 'register', auth.userId);
      let verification;
      try {
        verification = await verifyRegistrationResponse({
          response: body.response as unknown as RegistrationResponseJSON,
          expectedChallenge,
          expectedOrigin: origins,
          expectedRPID: rpID,
          requireUserVerification: true,
        });
      } catch {
        throw errors.badRequest(
          'passkey_invalid',
          'That passkey could not be added. Please try again.',
        );
      }
      if (!verification.verified || !verification.registrationInfo) {
        throw errors.badRequest(
          'passkey_invalid',
          'That passkey could not be added. Please try again.',
        );
      }
      const { credential } = verification.registrationInfo;
      await db
        .insert(passkeys)
        .values({
          id: credential.id,
          userId: auth.userId,
          publicKey: Buffer.from(credential.publicKey).toString('base64url'),
          counter: credential.counter,
          transports: credential.transports ?? [],
          label: body.label,
        })
        .onConflictDoNothing();
      return reply.code(201).send({ id: credential.id, label: body.label });
    },
  );

  app.get('/v1/auth/passkeys', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select({
        id: passkeys.id,
        label: passkeys.label,
        createdAt: passkeys.createdAt,
        lastUsedAt: passkeys.lastUsedAt,
      })
      .from(passkeys)
      .where(eq(passkeys.userId, auth.userId));
    return { passkeys: rows };
  });

  app.delete('/v1/auth/passkeys/:id', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: z.string().min(1).max(512) }), request.params);
    const removed = await db
      .delete(passkeys)
      .where(and(eq(passkeys.id, id), eq(passkeys.userId, auth.userId)))
      .returning({ id: passkeys.id });
    if (removed.length === 0) throw errors.notFound();
    return reply.code(204).send();
  });

  app.post(
    '/v1/auth/passkeys/login/options',
    { config: { access: 'none', rateLimit: { max: 20, timeWindow: 15 * MINUTE_MS } } },
    async () => {
      // Discoverable credentials: the browser offers the person's passkeys, so no email is needed and none is revealed.
      const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
      const [row] = await db
        .insert(webauthnChallenges)
        .values({
          purpose: 'login',
          challenge: options.challenge,
          expiresAt: new Date(deps.clock().getTime() + CHALLENGE_TTL_MS),
        })
        .returning({ id: webauthnChallenges.id });
      return { challengeId: row?.id, options };
    },
  );

  app.post(
    '/v1/auth/passkeys/login/verify',
    { config: { access: 'none', rateLimit: { max: 20, timeWindow: 15 * MINUTE_MS } } },
    async (request, reply) => {
      const body = parse(
        z.object({ challengeId: z.uuid(), response: credentialJson }),
        request.body,
      );
      const expectedChallenge = await takeChallenge(body.challengeId, 'login', null);
      const response = body.response as unknown as AuthenticationResponseJSON;
      const fail = () => errors.badRequest('passkey_invalid', 'That passkey was not recognised.');
      const [key] = await db
        .select()
        .from(passkeys)
        .where(eq(passkeys.id, String(response.id ?? '')));
      if (!key) throw fail();
      let verification;
      try {
        verification = await verifyAuthenticationResponse({
          response,
          expectedChallenge,
          expectedOrigin: origins,
          expectedRPID: rpID,
          requireUserVerification: true,
          credential: {
            id: key.id,
            publicKey: Buffer.from(key.publicKey, 'base64url'),
            counter: key.counter,
            transports: key.transports as never,
          },
        });
      } catch {
        throw fail();
      }
      if (!verification.verified) throw fail();
      const [user] = await db
        .select({ status: users.status })
        .from(users)
        .where(eq(users.id, key.userId));
      if (!user || user.status === 'deleted') throw fail();
      await db
        .update(passkeys)
        .set({ counter: verification.authenticationInfo.newCounter, lastUsedAt: deps.clock() })
        .where(eq(passkeys.id, key.id));
      const platform = readPlatform(request);
      const { token } = await createSession(deps, key.userId, platform, 'Passkey sign-in');
      if (platform === 'web') {
        setSessionCookie(reply, token, config.env === 'production', config.sessionTtlMs);
        return { status: user.status };
      }
      return { status: user.status, token };
    },
  );
}
