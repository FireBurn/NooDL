// Fails if the exported web app's JavaScript exceeds the performance budget
// (docs/PERFORMANCE.md). Usage: node scripts/check-bundle-size.mjs <dist-dir>
import { readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const BUDGET_GZIP_BYTES = 600 * 1024;
const dir = join(process.argv[2] ?? 'dist', '_expo/static/js/web');
let total = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const path = join(dir, file);
  const gz = gzipSync(readFileSync(path)).length;
  total += gz;
  process.stdout.write(
    `${file}: ${(statSync(path).size / 1024).toFixed(0)} KB, ${(gz / 1024).toFixed(0)} KB gzipped\n`,
  );
}
process.stdout.write(
  `Total gzipped JavaScript: ${(total / 1024).toFixed(0)} KB (budget ${BUDGET_GZIP_BYTES / 1024} KB)\n`,
);
if (total > BUDGET_GZIP_BYTES) {
  process.stderr.write('Over the JavaScript budget.\n');
  process.exit(1);
}
