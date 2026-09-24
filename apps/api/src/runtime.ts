import type { Config } from './config.js';
import type { DatabaseHandle } from './db/client.js';
import type { Deps } from './deps.js';
import { systemClock } from './lib/time.js';
import { NoClassifier } from './services/classifier.js';
import { LocalKeyService } from './services/keys.js';
import { DevOutboxMailer } from './services/mailer.js';
import { LocalEventBus } from './services/events.js';
import { DevPushProvider, PushNotifier } from './services/notifier.js';
import { FileSystemStorage } from './services/storage.js';

/**
 * Dependencies for a running process. Production needs real adapters for mail,
 * object storage and key management, which are not written yet, so production
 * start-up is refused rather than silently using development substitutes.
 */
export function runtimeDeps(config: Config, handle: DatabaseHandle): Deps {
  if (config.env === 'production') {
    throw new Error(
      'Production adapters for mail, storage and key management are not implemented yet',
    );
  }
  return {
    config,
    db: handle.db,
    mailer: new DevOutboxMailer(handle.db),
    events: new LocalEventBus(),
    notifier: new PushNotifier(handle.db, new DevPushProvider(handle.db), (error) =>
      process.stderr.write(`push delivery failed: ${(error as Error).message}\n`),
    ),
    storage: new FileSystemStorage(config.storageDir),
    keys: new LocalKeyService(config.keyEncryptionKey),
    classifier: new NoClassifier(),
    clock: systemClock,
  };
}
