import type { Config } from './config.js';
import type { Database } from './db/client.js';
import type { Clock } from './lib/time.js';
import type { VerificationAssessor } from './services/assessor.js';
import type { ImageClassifier, TextClassifier } from './services/classifier.js';
import type { KeyService } from './services/keys.js';
import type { Mailer } from './services/mailer.js';
import type { EventBus } from './services/events.js';
import type { Notifier } from './services/notifier.js';
import type { ObjectStorage } from './services/storage.js';

/** Everything a route needs from the outside world, so tests can substitute any part. */
export interface Deps {
  config: Config;
  db: Database;
  mailer: Mailer;
  notifier: Notifier;
  events: EventBus;
  storage: ObjectStorage;
  keys: KeyService;
  classifier: ImageClassifier;
  textClassifier: TextClassifier;
  assessor: VerificationAssessor;
  clock: Clock;
}
