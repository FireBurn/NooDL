import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Envelope encryption with AES-256-GCM (decision D5). Each object gets a fresh
 * data key; the data key is stored only after wrapping with the
 * key-encryption key (KEK). In production the KEK should live in a KMS; this
 * interface lets that adapter replace `LocalKeyService` without other changes.
 */
export interface KeyService {
  wrap(dataKey: Buffer): Promise<string>;
  unwrap(wrapped: string): Promise<Buffer>;
}

const IV_BYTES = 12;
const TAG_BYTES = 16;
const FORMAT_VERSION = 'v1';

function seal(key: Buffer, plaintext: Buffer, associatedData: Buffer): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(associatedData);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

function open(key: Buffer, sealed: Buffer, associatedData: Buffer): Buffer {
  if (sealed.length < IV_BYTES + TAG_BYTES) throw new Error('Encrypted payload is truncated');
  const iv = sealed.subarray(0, IV_BYTES);
  const tag = sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(associatedData);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
}

export class LocalKeyService implements KeyService {
  constructor(private readonly kek: Buffer) {
    if (kek.length !== 32) throw new Error('Key-encryption key must be 32 bytes');
  }

  async wrap(dataKey: Buffer): Promise<string> {
    return `${FORMAT_VERSION}.${seal(this.kek, dataKey, Buffer.from('noodl-data-key')).toString('base64')}`;
  }

  async unwrap(wrapped: string): Promise<Buffer> {
    const [version, payload] = wrapped.split('.');
    if (version !== FORMAT_VERSION || !payload) throw new Error('Unsupported wrapped key format');
    return open(this.kek, Buffer.from(payload, 'base64'), Buffer.from('noodl-data-key'));
  }
}

/** Encrypt a payload under a fresh data key. `context` binds the ciphertext to its record. */
export async function encryptObject(
  keys: KeyService,
  plaintext: Buffer,
  context: string,
): Promise<{ ciphertext: Buffer; wrappedKey: string }> {
  const dataKey = randomBytes(32);
  try {
    const ciphertext = seal(dataKey, plaintext, Buffer.from(context));
    return { ciphertext, wrappedKey: await keys.wrap(dataKey) };
  } finally {
    dataKey.fill(0);
  }
}

export async function decryptObject(
  keys: KeyService,
  ciphertext: Buffer,
  wrappedKey: string,
  context: string,
): Promise<Buffer> {
  const dataKey = await keys.unwrap(wrappedKey);
  try {
    return open(dataKey, ciphertext, Buffer.from(context));
  } finally {
    dataKey.fill(0);
  }
}
