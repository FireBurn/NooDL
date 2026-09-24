// Opt-in: runs only when S3_TEST_ENDPOINT points at an S3-compatible server (MinIO, s3rver or a real bucket).
import { S3Client } from '@aws-sdk/client-s3';
import { expect, it } from 'vitest';
import { S3Storage } from './storage.js';

it.skipIf(!process.env.S3_TEST_ENDPOINT)(
  'S3 adapter round-trips against an S3-compatible server',
  async () => {
    const client = new S3Client({
      region: 'eu-west-2',
      endpoint: process.env.S3_TEST_ENDPOINT,
      forcePathStyle: true,
      credentials: { accessKeyId: 'S3RVER', secretAccessKey: 'S3RVER' },
    });
    const storage = new S3Storage(client, {
      'profile-media': 'p',
      'message-media': 'm',
      'verification-evidence': 'e',
    });
    await storage.put('verification-evidence', 'user/abc', Buffer.from('ciphertext'));
    expect(await storage.get('verification-evidence', 'user/abc')).toEqual(
      Buffer.from('ciphertext'),
    );
    expect(await storage.get('profile-media', 'user/abc')).toBeNull();
    await storage.delete('verification-evidence', 'user/abc');
    expect(await storage.get('verification-evidence', 'user/abc')).toBeNull();
  },
);
