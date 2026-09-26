import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

const base64Key = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64-encoded');

const envSchema = z.object({
  APP_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  /** PostgreSQL connection string. When absent, PGlite is used (development and tests only). */
  DATABASE_URL: z.string().optional(),
  /** Directory for the PGlite data files. Omit for an in-memory database. */
  PGLITE_DIR: z.string().optional(),
  STORAGE_DIR: z.string().default('.data/storage'),
  KEY_ENCRYPTION_KEY: base64Key.optional(),
  MEDIA_URL_SECRET: base64Key.optional(),
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  /** Base URL of the web app, used in email links. Tokens go in the fragment so they never reach server logs. */
  WEB_APP_URL: z.string().url().default('http://localhost:8081'),
  WEB_ORIGINS: z.string().default('http://localhost:8081,http://localhost:5173'),
  ALLOW_DEVELOPMENT_COUNTRIES: booleanString,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** SMTP connection URL for outgoing email, for example smtps://user:pass@smtp.example.com. Unset: development outbox. */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('NooDL <no-reply@noodl.fireburn.co.uk>'),
  /** S3-compatible storage. Unset: local files under STORAGE_DIR. */
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('eu-west-2'),
  S3_BUCKET_PROFILE: z.string().optional(),
  S3_BUCKET_MESSAGES: z.string().optional(),
  S3_BUCKET_EVIDENCE: z.string().optional(),
  /** Push notifications: `dev` records locally, `expo` sends through Expo, `none` sends nothing. */
  PUSH_PROVIDER: z.enum(['dev', 'expo', 'none']).default('dev'),
  EXPO_ACCESS_TOKEN: z.string().optional(),
  /** Unreleased features switched on for development and tests only, for example `encounter_diary`. Refused in production. */
  PREVIEW_FEATURES: z.string().default(''),
  /** AWS KMS key ID or ARN for wrapping data keys. Unset: the local KEY_ENCRYPTION_KEY is used. */
  KMS_KEY_ID: z.string().optional(),
  /** Where rate-limit counters live: `memory` for one instance, `postgres` for several. */
  RATE_LIMIT_STORE: z.enum(['memory', 'postgres']).default('memory'),
  /** Bearer token for /metrics. Unset: the endpoint does not exist. */
  METRICS_TOKEN: z.string().min(24).optional(),
  /** WebAuthn relying party ID: the registrable domain of the web app, for example noodl.fireburn.co.uk. */
  WEBAUTHN_RP_ID: z.string().default('localhost'),
  /** Comma-separated kill switches, for example `image_messages,chat_requests`. See lib/features.ts. */
  DISABLED_FEATURES: z.string().default(''),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  databaseUrl: string | undefined;
  pgliteDir: string | undefined;
  storageDir: string;
  keyEncryptionKey: Buffer;
  mediaUrlSecret: Buffer;
  publicApiUrl: string;
  webAppUrl: string;
  webOrigins: string[];
  allowDevelopmentCountries: boolean;
  logLevel: string;
  disabledFeatures: string[];
  webauthnRpId: string;
  metricsToken: string | undefined;
  rateLimitStore: 'memory' | 'postgres';
  previewFeatures: string[];
  kmsKeyId: string | undefined;
  smtpUrl: string | undefined;
  mailFrom: string;
  s3: {
    endpoint: string | undefined;
    region: string;
    buckets: { profile: string; messages: string; evidence: string };
  } | null;
  pushProvider: 'dev' | 'expo' | 'none';
  expoAccessToken: string | undefined;
  /** Session lifetime; sliding while in use. */
  sessionTtlMs: number;
}

/** Fixed keys for development and tests only. Production refuses to start without real keys. */
const DEVELOPMENT_KEY = Buffer.alloc(32, 7);
const DEVELOPMENT_MEDIA_SECRET = Buffer.alloc(32, 9);

/**
 * The web app, staff console and passkeys must use real HTTPS origins in production.
 * A passkey relying party ID must be the web app's host or a parent domain of it.
 */
function checkProductionWebOrigins(webAppUrl: string, webOrigins: string, rpId: string): void {
  const origins = [webAppUrl, ...webOrigins.split(',').map((o) => o.trim())].filter(Boolean);
  for (const origin of origins) {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.hostname === 'localhost')
      throw new Error('WEB_APP_URL and WEB_ORIGINS must be HTTPS origins in production');
  }
  const host = new URL(webAppUrl).hostname;
  if (rpId === 'localhost' || !(host === rpId || host.endsWith(`.${rpId}`)))
    throw new Error('WEBAUTHN_RP_ID must be the web app host or a parent domain in production');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${problems}`);
  }
  const e = parsed.data;
  const production = e.APP_ENV === 'production';
  if (production) {
    const missing = [
      !e.DATABASE_URL && 'DATABASE_URL',
      !e.KEY_ENCRYPTION_KEY && 'KEY_ENCRYPTION_KEY',
      !e.MEDIA_URL_SECRET && 'MEDIA_URL_SECRET',
      !e.SMTP_URL && 'SMTP_URL',
      !(e.S3_BUCKET_PROFILE && e.S3_BUCKET_MESSAGES && e.S3_BUCKET_EVIDENCE) &&
        'S3_BUCKET_PROFILE, S3_BUCKET_MESSAGES, S3_BUCKET_EVIDENCE',
    ].filter(Boolean);
    if (e.PREVIEW_FEATURES.trim())
      throw new Error('PREVIEW_FEATURES must not be set in production');
    if (e.PUSH_PROVIDER === 'dev')
      throw new Error('PUSH_PROVIDER must be expo or none in production');
    if (missing.length > 0)
      throw new Error(`Production configuration is missing: ${missing.join(', ')}`);
    if (e.ALLOW_DEVELOPMENT_COUNTRIES) {
      throw new Error('ALLOW_DEVELOPMENT_COUNTRIES must not be enabled in production');
    }
    checkProductionWebOrigins(e.WEB_APP_URL, e.WEB_ORIGINS, e.WEBAUTHN_RP_ID);
  }
  return {
    env: e.APP_ENV,
    host: e.HOST,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    pgliteDir: e.PGLITE_DIR,
    storageDir: e.STORAGE_DIR,
    keyEncryptionKey: e.KEY_ENCRYPTION_KEY
      ? Buffer.from(e.KEY_ENCRYPTION_KEY, 'base64')
      : DEVELOPMENT_KEY,
    mediaUrlSecret: e.MEDIA_URL_SECRET
      ? Buffer.from(e.MEDIA_URL_SECRET, 'base64')
      : DEVELOPMENT_MEDIA_SECRET,
    publicApiUrl: e.PUBLIC_API_URL,
    webAppUrl: e.WEB_APP_URL,
    webOrigins: e.WEB_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    allowDevelopmentCountries: e.ALLOW_DEVELOPMENT_COUNTRIES ?? !production,
    logLevel: e.LOG_LEVEL,
    sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
    disabledFeatures: e.DISABLED_FEATURES.split(',')
      .map((f) => f.trim())
      .filter(Boolean),
    webauthnRpId: e.WEBAUTHN_RP_ID,
    metricsToken: e.METRICS_TOKEN,
    rateLimitStore: e.RATE_LIMIT_STORE,
    kmsKeyId: e.KMS_KEY_ID,
    previewFeatures: e.PREVIEW_FEATURES.split(',')
      .map((f) => f.trim())
      .filter(Boolean),
    smtpUrl: e.SMTP_URL,
    mailFrom: e.MAIL_FROM,
    s3:
      e.S3_BUCKET_PROFILE && e.S3_BUCKET_MESSAGES && e.S3_BUCKET_EVIDENCE
        ? {
            endpoint: e.S3_ENDPOINT,
            region: e.S3_REGION,
            buckets: {
              profile: e.S3_BUCKET_PROFILE,
              messages: e.S3_BUCKET_MESSAGES,
              evidence: e.S3_BUCKET_EVIDENCE,
            },
          }
        : null,
    pushProvider: e.PUSH_PROVIDER,
    expoAccessToken: e.EXPO_ACCESS_TOKEN,
  };
}
