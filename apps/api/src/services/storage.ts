import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

export const BUCKETS = ['profile-media', 'message-media', 'verification-evidence'] as const;
export type Bucket = (typeof BUCKETS)[number];

/**
 * Private object storage. Buckets are separate so that verification evidence
 * can live under a different access policy (and, in production, a different
 * account) from ordinary media. Production needs an S3-compatible adapter.
 */
export interface ObjectStorage {
  put(bucket: Bucket, key: string, body: Buffer): Promise<void>;
  get(bucket: Bucket, key: string): Promise<Buffer | null>;
  delete(bucket: Bucket, key: string): Promise<void>;
}

const KEY_PATTERN = /^[a-z0-9][a-z0-9/_-]{0,200}$/;

export class FileSystemStorage implements ObjectStorage {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private path(bucket: Bucket, key: string): string {
    if (!KEY_PATTERN.test(key) || key.includes('..')) throw new Error('Invalid storage key');
    const full = resolve(join(this.root, bucket, key));
    if (!full.startsWith(this.root + sep)) throw new Error('Invalid storage key');
    return full;
  }

  async put(bucket: Bucket, key: string, body: Buffer): Promise<void> {
    const path = this.path(bucket, key);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, body, { mode: 0o600 });
  }

  async get(bucket: Bucket, key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(bucket, key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async delete(bucket: Bucket, key: string): Promise<void> {
    await rm(this.path(bucket, key), { force: true });
  }
}

/** In-memory storage for tests. */
export class MemoryStorage implements ObjectStorage {
  readonly objects = new Map<string, Buffer>();

  async put(bucket: Bucket, key: string, body: Buffer): Promise<void> {
    this.objects.set(`${bucket}/${key}`, Buffer.from(body));
  }

  async get(bucket: Bucket, key: string): Promise<Buffer | null> {
    return this.objects.get(`${bucket}/${key}`) ?? null;
  }

  async delete(bucket: Bucket, key: string): Promise<void> {
    this.objects.delete(`${bucket}/${key}`);
  }
}
