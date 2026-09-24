import { S3Client } from '@aws-sdk/client-s3';
import { Expo } from 'expo-server-sdk';
import type { Config } from './config.js';
import type { DatabaseHandle } from './db/client.js';
import type { Deps } from './deps.js';
import { systemClock } from './lib/time.js';
import { NoClassifier, NoTextClassifier } from './services/classifier.js';
import { LocalEventBus } from './services/events.js';
import { NoAssessor } from './services/assessor.js';
import { KMSClient } from '@aws-sdk/client-kms';
import { KmsKeyService, LocalKeyService } from './services/keys.js';
import { DevOutboxMailer, SmtpMailer, type Mailer } from './services/mailer.js';
import {
  DevPushProvider,
  ExpoPushProvider,
  PushNotifier,
  type PushProvider,
} from './services/notifier.js';
import { FileSystemStorage, S3Storage, type ObjectStorage } from './services/storage.js';

/** A provider that deliberately sends nothing (PUSH_PROVIDER=none). */
const noPush: PushProvider = { send: async () => undefined };

/**
 * Dependencies for a running process, chosen from configuration. Production
 * start-up is refused by `loadConfig` unless real mail, storage and push
 * settings are present, so development substitutes can never run there.
 */
export function runtimeDeps(config: Config, handle: DatabaseHandle): Deps {
  const mailer: Mailer = config.smtpUrl
    ? new SmtpMailer(config.smtpUrl, config.mailFrom)
    : new DevOutboxMailer(handle.db);
  const storage: ObjectStorage = config.s3
    ? new S3Storage(
        new S3Client({
          region: config.s3.region,
          ...(config.s3.endpoint ? { endpoint: config.s3.endpoint, forcePathStyle: true } : {}),
        }),
        {
          'profile-media': config.s3.buckets.profile,
          'message-media': config.s3.buckets.messages,
          'verification-evidence': config.s3.buckets.evidence,
        },
      )
    : new FileSystemStorage(config.storageDir);
  const push: PushProvider =
    config.pushProvider === 'expo'
      ? new ExpoPushProvider(
          new Expo(config.expoAccessToken ? { accessToken: config.expoAccessToken } : {}),
        )
      : config.pushProvider === 'none'
        ? noPush
        : new DevPushProvider(handle.db);
  return {
    config,
    db: handle.db,
    mailer,
    events: new LocalEventBus(),
    notifier: new PushNotifier(handle.db, push, (error) =>
      process.stderr.write(`push delivery failed: ${(error as Error).message}\n`),
    ),
    storage,
    // KMS when configured; otherwise the key-encryption key from configuration (development, or production before a KMS exists).
    keys: config.kmsKeyId
      ? new KmsKeyService(
          new KMSClient({ region: config.s3?.region ?? 'eu-west-2' }),
          config.kmsKeyId,
        )
      : new LocalKeyService(config.keyEncryptionKey),
    classifier: new NoClassifier(),
    assessor: new NoAssessor(),
    textClassifier: new NoTextClassifier(),
    clock: systemClock,
  };
}
