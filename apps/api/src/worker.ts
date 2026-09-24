import { loadConfig } from './config.js';
import { openDatabase } from './db/client.js';
import { runPeriodicJobs } from './jobs/index.js';
import { runtimeDeps } from './runtime.js';

const INTERVAL_MS = 10 * 60_000;

const config = loadConfig();
const handle = openDatabase(config);
const deps = runtimeDeps(config, handle);
await handle.migrate();

async function tick(): Promise<void> {
  try {
    const results = await runPeriodicJobs(deps);
    process.stdout.write(
      `${new Date().toISOString()} ${results.map((r) => `${r.name}=${r.processed}`).join(' ')}\n`,
    );
  } catch (error) {
    process.stderr.write(
      `${new Date().toISOString()} periodic jobs failed: ${(error as Error).message}\n`,
    );
  }
}

await tick();
const timer = setInterval(() => void tick(), INTERVAL_MS);
const stop = async () => {
  clearInterval(timer);
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
