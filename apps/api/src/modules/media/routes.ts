import multipart from '@fastify/multipart';
import { platformSchema, uuidSchema, VISIBILITY_LEVELS } from '@noodl/shared';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { media, users } from '../../db/schema.js';
import type { Deps } from '../../deps.js';
import { errors } from '../../lib/errors.js';
import { parse } from '../../lib/validate.js';
import { requireAuth } from '../../plugins/auth.js';
import type { Bucket } from '../../services/storage.js';
import { expirePhotoCheck } from '../verification/service.js';
import { assertSwitchedOn } from '../../lib/features.js';
import { canViewMedia, type MediaRow } from './access.js';
import { MAX_UPLOAD_BYTES, newStorageKey, processImage } from './process.js';
import { signMediaUrl, verifyMediaSignature } from './signing.js';

const MAX_PROFILE_PHOTOS = 6;

export function bucketFor(purpose: MediaRow['purpose']): Bucket {
  return purpose === 'profile' ? 'profile-media' : 'message-media';
}

export async function readUpload(
  request: FastifyRequest,
): Promise<{ file: Buffer; fields: Record<string, string> }> {
  if (!request.isMultipart()) throw errors.unsupported('Send the image as a multipart upload.');
  const part = await request.file();
  if (!part) throw errors.validation({ file: 'Choose an image to upload' });
  let file: Buffer;
  try {
    file = await part.toBuffer();
  } catch (error) {
    if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE')
      throw errors.tooLarge('Images must be 10 MB or smaller.');
    throw error;
  }
  const fields: Record<string, string> = {};
  for (const [name, value] of Object.entries(part.fields)) {
    const field = Array.isArray(value) ? value[0] : value;
    if (field && field.type === 'field' && typeof field.value === 'string')
      fields[name] = field.value;
  }
  return { file, fields };
}

/** Status for a non-message image: explicit images are refused, unchecked ones wait for review. */
function statusForPublicImage(verdict: 'safe' | 'explicit' | 'unknown'): MediaRow['status'] {
  if (verdict === 'safe') return 'ready';
  if (verdict === 'explicit') return 'rejected';
  return 'pending_review';
}

export async function mediaRoutes(app: FastifyInstance, deps: Deps): Promise<void> {
  const { db, storage, config } = deps;
  await app.register(multipart, {
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5, fieldSize: 1024 },
  });

  app.post(
    '/v1/photos',
    { config: { access: 'account', rateLimit: { max: 30, timeWindow: 3_600_000 } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      if (auth.status === 'banned' || auth.status === 'suspended') throw errors.forbidden();
      assertSwitchedOn(deps.config, 'photo_uploads');
      const { file, fields } = await readUpload(request);
      const visibility = z.enum(VISIBILITY_LEVELS).catch('matches').parse(fields.visibility);
      const existing = await db
        .select({ id: media.id })
        .from(media)
        .where(
          and(
            eq(media.ownerId, auth.userId),
            eq(media.purpose, 'profile'),
            ne(media.status, 'removed'),
          ),
        );
      if (existing.length >= MAX_PROFILE_PHOTOS) {
        throw errors.conflict(
          'too_many_photos',
          `You can have up to ${MAX_PROFILE_PHOTOS} profile photos.`,
        );
      }
      const image = await processImage(file, deps.classifier);
      const status = statusForPublicImage(image.verdict);
      if (status === 'rejected') {
        throw errors.badRequest(
          'explicit_profile_photo',
          'Profile photos cannot be sexually explicit. Try a different photo.',
        );
      }
      const storageKey = newStorageKey(auth.userId);
      await storage.put('profile-media', storageKey, image.body);
      const [row] = await db
        .insert(media)
        .values({
          ownerId: auth.userId,
          purpose: 'profile',
          storageKey,
          status,
          mimeType: image.mimeType,
          width: image.width,
          height: image.height,
          classifierVerdict: image.verdict,
          visibility,
          position: existing.length,
        })
        .returning({ id: media.id, status: media.status, visibility: media.visibility });
      // A new photo has not been compared with the face check, so the photo badge lapses.
      await expirePhotoCheck(db, auth.userId, deps.clock());
      return reply.code(201).send(row);
    },
  );

  app.get('/v1/photos', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select({
        id: media.id,
        status: media.status,
        visibility: media.visibility,
        position: media.position,
      })
      .from(media)
      .where(
        and(
          eq(media.ownerId, auth.userId),
          eq(media.purpose, 'profile'),
          ne(media.status, 'removed'),
        ),
      )
      .orderBy(asc(media.position));
    return { photos: rows };
  });

  app.patch('/v1/photos/:id', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const body = parse(
      z.object({
        visibility: z.enum(VISIBILITY_LEVELS).optional(),
        position: z.number().int().min(0).max(20).optional(),
      }),
      request.body,
    );
    const [row] = await db
      .update(media)
      .set(body)
      .where(
        and(
          eq(media.id, id),
          eq(media.ownerId, auth.userId),
          eq(media.purpose, 'profile'),
          ne(media.status, 'removed'),
        ),
      )
      .returning({ id: media.id, visibility: media.visibility, position: media.position });
    if (!row) throw errors.notFound();
    return row;
  });

  app.delete('/v1/photos/:id', { config: { access: 'account' } }, async (request, reply) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const [row] = await db
      .update(media)
      .set({ status: 'removed' })
      .where(and(eq(media.id, id), eq(media.ownerId, auth.userId), eq(media.purpose, 'profile')))
      .returning();
    if (!row) throw errors.notFound();
    await storage.delete('profile-media', row.storageKey);
    return reply.code(204).send();
  });

  /** A face photo offered with chat requests. Seen only by recipients of those requests. */
  app.post(
    '/v1/request-photos',
    { config: { rateLimit: { max: 20, timeWindow: 3_600_000 } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { file } = await readUpload(request);
      const image = await processImage(file, deps.classifier);
      const status = statusForPublicImage(image.verdict);
      if (status === 'rejected') {
        throw errors.badRequest(
          'explicit_face_photo',
          'A face photo for a chat request cannot be sexually explicit.',
        );
      }
      const storageKey = newStorageKey(auth.userId);
      await storage.put('message-media', storageKey, image.body);
      const [row] = await db
        .insert(media)
        .values({
          ownerId: auth.userId,
          purpose: 'request_face',
          storageKey,
          status,
          mimeType: image.mimeType,
          width: image.width,
          height: image.height,
          classifierVerdict: image.verdict,
        })
        .returning({ id: media.id, status: media.status });
      return reply.code(201).send(row);
    },
  );

  app.get('/v1/media/:id/url', { config: { access: 'account' } }, async (request) => {
    const auth = requireAuth(request);
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const [item] = await db.select().from(media).where(eq(media.id, id));
    const viewer = { userId: auth.userId, platform: auth.platform, country: auth.country };
    if (!item || !(await canViewMedia(deps, viewer, item))) throw errors.notFound();
    return signMediaUrl(
      config.publicApiUrl,
      config.mediaUrlSecret,
      id,
      auth.userId,
      auth.platform,
      deps.clock(),
    );
  });

  app.get('/v1/media/:id/content', { config: { access: 'none' } }, async (request, reply) => {
    const { id } = parse(z.object({ id: uuidSchema }), request.params);
    const q = parse(
      z.object({
        v: uuidSchema,
        p: platformSchema,
        e: z.coerce.number().int(),
        s: z.string().max(100),
      }),
      request.query,
    );
    if (!verifyMediaSignature(config.mediaUrlSecret, id, q.v, q.p, q.e, q.s, deps.clock()))
      throw errors.notFound();
    const [item] = await db.select().from(media).where(eq(media.id, id));
    if (!item) throw errors.notFound();
    // Re-check with the viewer's current state; the URL alone grants nothing.
    const [viewer] = await db
      .select({ status: users.status, country: users.country })
      .from(users)
      .where(eq(users.id, q.v));
    if (!viewer || viewer.status === 'deleted' || viewer.status === 'banned')
      throw errors.notFound();
    if (!(await canViewMedia(deps, { userId: q.v, platform: q.p, country: viewer.country }, item)))
      throw errors.notFound();
    const body = await storage.get(bucketFor(item.purpose), item.storageKey);
    if (!body) throw errors.notFound();
    return reply
      .header('content-type', item.mimeType)
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff')
      .header('content-disposition', 'inline')
      .send(body);
  });
}
