import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/client.js';
import { NoClassifier } from './services/classifier.js';
import { LocalKeyService } from './services/keys.js';
import { DevOutboxMailer } from './services/mailer.js';
import { FileSystemStorage } from './services/storage.js';
import { systemClock } from './lib/time.js';

const config = loadConfig();
if (config.env === 'production') {
  // The production mail, storage and key adapters are not written yet; refuse to run with development substitutes.
  throw new Error(
    'Production adapters for mail, storage and key management are not implemented yet',
  );
}
const handle = openDatabase(config);
await handle.migrate();

const app = await buildApp({
  config,
  db: handle.db,
  mailer: new DevOutboxMailer(handle.db),
  storage: new FileSystemStorage(config.storageDir),
  keys: new LocalKeyService(config.keyEncryptionKey),
  classifier: new NoClassifier(),
  clock: systemClock,
});

const shutdown = async () => {
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ host: config.host, port: config.port });
