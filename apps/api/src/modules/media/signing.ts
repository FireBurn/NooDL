import { createHmac } from 'node:crypto';
import { constantTimeEqual } from '../../lib/tokens.js';

export const MEDIA_URL_TTL_MS = 5 * 60_000;

function signature(
  secret: Buffer,
  mediaId: string,
  viewerId: string,
  platform: string,
  expires: number,
): string {
  return createHmac('sha256', secret)
    .update(`${mediaId}.${viewerId}.${platform}.${expires}`)
    .digest('base64url');
}

/**
 * A short-lived URL bound to one viewer and the platform they were using, so
 * platform feature rules still apply when it is fetched. Access is checked
 * again when it is used.
 */
export function signMediaUrl(
  baseUrl: string,
  secret: Buffer,
  mediaId: string,
  viewerId: string,
  platform: string,
  now: Date,
) {
  const expires = now.getTime() + MEDIA_URL_TTL_MS;
  const sig = signature(secret, mediaId, viewerId, platform, expires);
  return {
    url: `${baseUrl}/v1/media/${mediaId}/content?v=${viewerId}&p=${platform}&e=${expires}&s=${sig}`,
    expiresAt: new Date(expires).toISOString(),
  };
}

export function verifyMediaSignature(
  secret: Buffer,
  mediaId: string,
  viewerId: string,
  platform: string,
  expires: number,
  sig: string,
  now: Date,
): boolean {
  if (!Number.isFinite(expires) || expires < now.getTime()) return false;
  return constantTimeEqual(signature(secret, mediaId, viewerId, platform, expires), sig);
}
