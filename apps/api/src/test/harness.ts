import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, type DatabaseHandle } from '../db/client.js';
import { devOutbox, users } from '../db/schema.js';
import type { Deps } from '../deps.js';
import type { ClassifierVerdict } from '@noodl/shared';
import type { ImageClassifier } from '../services/classifier.js';
import { LocalKeyService } from '../services/keys.js';
import { DevOutboxMailer } from '../services/mailer.js';
import { MemoryStorage } from '../services/storage.js';

export class FakeClassifier implements ImageClassifier {
  readonly name = 'fake';
  verdict: ClassifierVerdict = 'safe';
  async classify(): Promise<ClassifierVerdict> {
    return this.verdict;
  }
}

export interface Harness {
  app: FastifyInstance;
  deps: Deps;
  handle: DatabaseHandle;
  storage: MemoryStorage;
  classifier: FakeClassifier;
  now: { value: Date };
  close(): Promise<void>;
}

/** A fresh in-memory database and app per test file. */
export async function createHarness(options: { rateLimit?: boolean } = {}): Promise<Harness> {
  const handle = openDatabase({});
  await handle.migrate();
  const now = { value: new Date('2026-09-24T12:00:00Z') };
  const storage = new MemoryStorage();
  const classifier = new FakeClassifier();
  const config = loadConfig({ APP_ENV: 'test', LOG_LEVEL: 'silent' });
  const deps: Deps = {
    config,
    db: handle.db,
    mailer: new DevOutboxMailer(handle.db),
    storage,
    keys: new LocalKeyService(config.keyEncryptionKey),
    classifier,
    clock: () => now.value,
  };
  const app = await buildApp(deps, { logger: false, rateLimit: options.rateLimit ?? false });
  await app.ready();
  return {
    app,
    deps,
    handle,
    storage,
    classifier,
    now,
    close: async () => {
      await app.close();
      await handle.close();
    },
  };
}

export interface Client {
  token: string;
  userId: string;
  request(method: string, url: string, body?: unknown): Promise<LightMyRequestResponse>;
}

export function tokenFromLastEmail(body: string): string {
  const match = /#token=([A-Za-z0-9_-]+)/.exec(body);
  if (!match?.[1]) throw new Error('No token in email');
  return match[1];
}

let counter = 0;

export async function lastEmailTo(h: Harness, email: string): Promise<string> {
  const rows = await h.deps.db.select().from(devOutbox).where(eq(devOutbox.recipient, email));
  const last = rows.at(-1);
  if (!last) throw new Error(`No email to ${email}`);
  return last.body;
}

export function makeRequester(
  h: Harness,
  token?: string,
  platform: 'ios' | 'android' | 'web' = 'android',
) {
  return (method: string, url: string, body?: unknown) =>
    h.app.inject({
      method: method as 'GET',
      url,
      headers: {
        'x-noodl-platform': platform,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { payload: body as object }),
    });
}

/**
 * Registers and signs in a fictitious user. With `status: 'active'` the
 * account is activated directly in the database, standing in for completed
 * verification, which has its own tests.
 */
export async function signUp(
  h: Harness,
  options: {
    status?: 'pending_email' | 'pending_verification' | 'active';
    dateOfBirth?: string;
    platform?: 'ios' | 'android' | 'web';
  } = {},
): Promise<Client & { email: string }> {
  counter += 1;
  const email = `person${counter}.${Date.now()}@example.test`;
  const anon = makeRequester(h, undefined, options.platform);
  const reg = await anon('POST', '/v1/auth/register', {
    email,
    password: 'correct horse battery staple',
    dateOfBirth: options.dateOfBirth ?? '1995-05-05',
    country: 'GB',
    acceptedTerms: true,
  });
  if (reg.statusCode !== 202) throw new Error(`register failed: ${reg.body}`);
  const login = await anon('POST', '/v1/auth/login', {
    email,
    password: 'correct horse battery staple',
  });
  if (login.statusCode !== 200) throw new Error(`login failed: ${login.body}`);
  const token = login.json().token as string;
  const [user] = await h.deps.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!user) throw new Error('user missing');
  const status = options.status ?? 'active';
  if (status !== 'pending_email') {
    await h.deps.db
      .update(users)
      .set({ status, emailConfirmedAt: h.now.value })
      .where(eq(users.id, user.id));
  }
  return { email, token, userId: user.id, request: makeRequester(h, token, options.platform) };
}

export interface ProfileOptions {
  nickname?: string;
  intents?: string[];
  genders?: string[];
  interestedInGenders?: string[];
  interests?: string[];
  interestsVisibility?: 'public' | 'matches' | 'chosen' | 'private';
  bio?: { value: string; visibility: 'public' | 'matches' | 'chosen' | 'private' };
  ageRange?: [number, number];
}

/** Creates a profile and match preferences for a test user. */
export async function createProfile(client: Client, options: ProfileOptions = {}): Promise<void> {
  const profile = await client.request('PUT', '/v1/profile', {
    nickname: options.nickname ?? 'Tester',
    intents: options.intents ?? ['dates', 'friends'],
    genders: {
      value: { options: options.genders ?? ['woman'], selfDescribed: [] },
      visibility: 'public',
    },
    interests: {
      value: options.interests ?? ['climbing'],
      visibility: options.interestsVisibility ?? 'public',
    },
    ...(options.bio ? { bio: options.bio } : {}),
  });
  if (profile.statusCode !== 200) throw new Error(`profile failed: ${profile.body}`);
  const prefs = await client.request('PUT', '/v1/preferences/match', {
    interestedInGenders: options.interestedInGenders ?? [],
    preferredAgeMin: options.ageRange?.[0] ?? 18,
    preferredAgeMax: options.ageRange?.[1] ?? 99,
  });
  if (prefs.statusCode !== 200) throw new Error(`preferences failed: ${prefs.body}`);
}

export async function member(h: Harness, options: ProfileOptions & { dateOfBirth?: string } = {}) {
  const client = await signUp(h, {
    ...(options.dateOfBirth ? { dateOfBirth: options.dateOfBirth } : {}),
  });
  await createProfile(client, options);
  return client;
}
