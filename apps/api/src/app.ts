import { sql } from 'drizzle-orm';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Deps } from './deps.js';
import { AppError } from './lib/errors.js';
import { passkeyRoutes } from './modules/auth/passkeys.js';
import { recoveryRoutes } from './modules/auth/recovery.js';
import { authRoutes } from './modules/auth/routes.js';
import { consentRoutes } from './modules/account/consents.js';
import { accountLifecycleRoutes } from './modules/account/lifecycle.js';
import { accountRoutes } from './modules/account/routes.js';
import { devRoutes } from './modules/dev/routes.js';
import { discoveryRoutes } from './modules/discovery/routes.js';
import { encounterRoutes } from './modules/encounters/routes.js';
import { vouchRoutes } from './modules/encounters/vouches.js';
import { diaryRoutes } from './modules/health/diary.js';
import { nudgeRoutes } from './modules/health/nudges.js';
import { healthRoutes } from './modules/health/routes.js';
import { liveRoutes } from './modules/live/routes.js';
import { notificationRoutes } from './modules/notifications/routes.js';
import { mediaRoutes } from './modules/media/routes.js';
import { chatRequestRoutes } from './modules/messaging/requests.js';
import { conversationRoutes } from './modules/messaging/routes.js';
import { profileRoutes } from './modules/profiles/routes.js';
import { blockRoutes } from './modules/safety/blocks.js';
import { reportRoutes } from './modules/safety/reports.js';
import { staffAdminRoutes } from './modules/staff/admin.js';
import { staffRoutes } from './modules/staff/routes.js';
import { dateOfBirthRoutes } from './modules/verification/dob.js';
import { verificationRoutes } from './modules/verification/routes.js';
import { CSRF_HEADER, PLATFORM_HEADER, registerAuth } from './plugins/auth.js';
import { registerMetrics } from './plugins/metrics.js';
import { postgresRateLimitStore } from './plugins/rateLimitStore.js';

export interface BuildOptions {
  /** Disable request logging (tests). */
  logger?: boolean;
  /** Tests exercise rate limits explicitly; other tests turn them off. */
  rateLimit?: boolean;
  /** Where logs go; tests capture them to check redaction. */
  logStream?: { write(line: string): void };
}

/**
 * Request logs record method, route and status only. Headers carrying
 * credentials are redacted, and bodies are never logged.
 */
const LOG_REDACT = ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'];

export async function buildApp(deps: Deps, options: BuildOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : {
            ...(options.logStream ? { stream: options.logStream } : {}),
            level: deps.config.logLevel,
            redact: { paths: LOG_REDACT, censor: '[redacted]' },
          },
    trustProxy: deps.config.env === 'production',
    bodyLimit: 64 * 1024,
  });

  // The web app and API are separate origins on the same site, so media may be embedded same-site only.
  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
  await app.register(cors, {
    origin: deps.config.webOrigins,
    credentials: true,
    allowedHeaders: ['content-type', 'authorization', CSRF_HEADER, PLATFORM_HEADER],
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: 60_000,
    enableDraftSpec: true,
    skipOnError: false,
    allowList: () => options.rateLimit === false,
    ...(deps.config.rateLimitStore === 'postgres'
      ? { store: postgresRateLimitStore(deps.db) as never }
      : {}),
    // Some transports (such as injected WebSocket upgrades) carry no remote address.
    keyGenerator: (request) => request.ip ?? 'unknown',
    errorResponseBuilder: (_request, context) => ({
      statusCode: context.statusCode,
      error: {
        code: 'rate_limited',
        message: 'Too many attempts. Please wait a little and try again.',
      },
    }),
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields ? { fields: error.fields } : {}),
        },
      });
    }
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 429) {
      return reply.code(429).send({
        error: {
          code: 'rate_limited',
          message: 'Too many attempts. Please wait a little and try again.',
        },
      });
    }
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      return reply
        .code(statusCode)
        .send({ error: { code: 'bad_request', message: 'That request could not be understood.' } });
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send({
      error: { code: 'internal', message: 'Something went wrong on our side. Please try again.' },
    });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: { code: 'not_found', message: 'That could not be found.' } }),
  );

  registerAuth(app, deps);
  const metrics = registerMetrics(app, deps);
  app.decorateRequest('staff', null);

  app.get('/health', { config: { access: 'none', rateLimit: false } }, async () => ({
    status: 'ok',
  }));

  /** Ready only when the database answers; used by load balancers and deploy checks. */
  app.get('/ready', { config: { access: 'none', rateLimit: false } }, async (request, reply) => {
    try {
      await deps.db.execute(sql`select 1`);
      return { status: 'ready' };
    } catch (error) {
      request.log.error({ err: error }, 'readiness check failed');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  authRoutes(app, deps);
  passkeyRoutes(app, deps);
  recoveryRoutes(app, deps);
  accountRoutes(app, deps);
  accountLifecycleRoutes(app, deps);
  consentRoutes(app, deps);
  profileRoutes(app, deps);
  discoveryRoutes(app, deps);
  blockRoutes(app, deps);
  await mediaRoutes(app, deps);
  chatRequestRoutes(app, deps);
  conversationRoutes(app, deps);
  encounterRoutes(app, deps);
  vouchRoutes(app, deps);
  healthRoutes(app, deps);
  diaryRoutes(app, deps);
  nudgeRoutes(app, deps);
  notificationRoutes(app, deps);
  await liveRoutes(app, deps, metrics.liveConnections);
  reportRoutes(app, deps);
  staffRoutes(app, deps);
  staffAdminRoutes(app, deps);
  verificationRoutes(app, deps);
  dateOfBirthRoutes(app, deps);
  devRoutes(app, deps);

  return app;
}
