import { randomBytes } from 'node:crypto';
import pg from 'pg';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, type DatabaseHandle } from '../db/client.js';
import * as OTPAuth from 'otpauth';
import { devOutbox, staff, users } from '../db/schema.js';
import { hashPassword } from '../lib/passwords.js';
import { sealTotpSecret, totpFor } from '../modules/staff/auth.js';
import type { Deps } from '../deps.js';
import type { ClassifierVerdict, StaffRole } from '@noodl/shared';
import { NoTextClassifier, type ImageClassifier } from '../services/classifier.js';
import { NoAssessor } from '../services/assessor.js';
import { LocalKeyService } from '../services/keys.js';
import { DevOutboxMailer } from '../services/mailer.js';
import { LocalEventBus } from '../services/events.js';
import { DevPushProvider, PushNotifier } from '../services/notifier.js';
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

/**
 * A fresh database per test file: in-memory PGlite by default, or a temporary
 * PostgreSQL database when TEST_DATABASE_URL is set (used by CI for parity).
 */
async function testDatabase(): Promise<DatabaseHandle> {
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) return openDatabase({});
  const name = `noodl_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const handle = openDatabase({ databaseUrl: url.toString() });
  return {
    ...handle,
    close: async () => {
      await handle.close();
      const cleanup = new pg.Client({ connectionString: adminUrl });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS ${name}`);
      await cleanup.end();
    },
  };
}

/** A fresh database and app per test file. */
export async function createHarness(options: { rateLimit?: boolean } = {}): Promise<Harness> {
  const handle = await testDatabase();
  await handle.migrate();
  const now = { value: new Date('2026-09-24T12:00:00Z') };
  const storage = new MemoryStorage();
  const classifier = new FakeClassifier();
  const config = loadConfig({ APP_ENV: 'test', LOG_LEVEL: 'silent' });
  const deps: Deps = {
    config,
    db: handle.db,
    mailer: new DevOutboxMailer(handle.db),
    events: new LocalEventBus(),
    notifier: new PushNotifier(handle.db, new DevPushProvider(handle.db), (error) => {
      throw error;
    }),
    storage,
    keys: new LocalKeyService(config.keyEncryptionKey),
    classifier,
    assessor: new NoAssessor(),
    textClassifier: new NoTextClassifier(),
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
  platform: 'ios' | 'android' | 'web';
  request(
    method: string,
    url: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<LightMyRequestResponse>;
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
  credential?: string,
  platform: 'ios' | 'android' | 'web' = 'android',
) {
  // Web clients authenticate with the session cookie plus the CSRF header; native clients with a bearer token.
  const authHeaders: Record<string, string> = credential
    ? platform === 'web'
      ? { cookie: `noodl_session=${credential}`, 'x-noodl-csrf': '1' }
      : { authorization: `Bearer ${credential}` }
    : {};
  return (method: string, url: string, body?: unknown, extraHeaders: Record<string, string> = {}) =>
    h.app.inject({
      method: method as 'GET',
      url,
      headers: { 'x-noodl-platform': platform, ...authHeaders, ...extraHeaders },
      ...(body === undefined ? {} : { payload: body as object }),
    });
}

/** Builds a multipart body with one file part and optional text fields. */
export function multipart(
  file: Buffer,
  fields: Record<string, string> = {},
  filename = 'photo.jpg',
) {
  const boundary = `----noodltest${Math.random().toString(16).slice(2)}`;
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: image/jpeg\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  return {
    payload: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

export async function upload(
  h: Harness,
  client: Client,
  url: string,
  file: Buffer,
  fields: Record<string, string> = {},
): Promise<LightMyRequestResponse> {
  const body = multipart(file, fields);
  return client.request('POST', url, body.payload, { 'content-type': body.contentType });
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
  const platform = options.platform ?? 'android';
  const token =
    platform === 'web'
      ? (/noodl_session=([^;]+)/.exec(String(login.headers['set-cookie']))?.[1] ?? '')
      : (login.json().token as string);
  const [user] = await h.deps.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!user) throw new Error('user missing');
  const status = options.status ?? 'active';
  if (status !== 'pending_email') {
    await h.deps.db
      .update(users)
      .set({ status, emailConfirmedAt: h.now.value })
      .where(eq(users.id, user.id));
  }
  return { email, token, userId: user.id, platform, request: makeRequester(h, token, platform) };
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

export async function member(
  h: Harness,
  options: ProfileOptions & { dateOfBirth?: string; platform?: 'ios' | 'android' | 'web' } = {},
) {
  const client = await signUp(h, {
    ...(options.dateOfBirth ? { dateOfBirth: options.dateOfBirth } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
  });
  await createProfile(client, options);
  return client;
}

export interface StaffClient {
  staffId: string;
  request(method: string, url: string, body?: unknown): Promise<LightMyRequestResponse>;
}

/** Creates a fictitious staff member with a TOTP secret and signs them in. */
export async function staffMember(h: Harness, roles: StaffRole[]): Promise<StaffClient> {
  const secret = new OTPAuth.Secret({ size: 20 }).base32;
  counter += 1;
  const email = `staff${counter}@noodl.test`;
  const [row] = await h.deps.db
    .insert(staff)
    .values({
      email,
      displayName: `Staff ${counter}`,
      passwordHash: await hashPassword('staff passphrase for tests'),
      totpSecret: await sealTotpSecret(h.deps.keys, secret),
      roles,
    })
    .returning({ id: staff.id });
  const code = totpFor(secret, email).generate({ timestamp: h.now.value.getTime() });
  const login = await h.app.inject({
    method: 'POST',
    url: '/staff/v1/login',
    payload: { email, password: 'staff passphrase for tests', code },
  });
  if (login.statusCode !== 200) throw new Error(`staff login failed: ${login.body}`);
  const token = login.json().token as string;
  return {
    staffId: row?.id as string,
    request: (method, url, body) =>
      h.app.inject({
        method: method as 'GET',
        url,
        headers: { authorization: `Staff ${token}` },
        ...(body === undefined ? {} : { payload: body as object }),
      }),
  };
}
