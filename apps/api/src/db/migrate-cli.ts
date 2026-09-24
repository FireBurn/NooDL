import { loadConfig } from '../config.js';
import { openDatabase } from './client.js';

const config = loadConfig();
const handle = openDatabase(config);
await handle.migrate();
await handle.close();
process.stdout.write('Migrations applied.\n');
