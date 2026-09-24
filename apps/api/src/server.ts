import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/client.js';
import { runtimeDeps } from './runtime.js';

const config = loadConfig();
const handle = openDatabase(config);
const deps = runtimeDeps(config, handle);
await handle.migrate();
const app = await buildApp(deps);

const shutdown = async () => {
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ host: config.host, port: config.port });
