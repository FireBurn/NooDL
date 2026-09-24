import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256-bit random token, URL-safe. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Tokens are high-entropy, so a fast hash is sufficient and lets the database
 * look them up by hash. Only the hash is stored.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Keyed hash of an identifier such as an email address, so it can be matched
 * later without being stored. The key is derived from the key-encryption key.
 */
export function identifierHash(kek: Buffer, identifier: string): string {
  const key = Buffer.from(hkdfSync('sha256', kek, Buffer.alloc(0), 'noodl-identifier-hash', 32));
  return createHmac('sha256', key).update(identifier.trim().toLowerCase()).digest('hex');
}
