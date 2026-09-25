#!/usr/bin/env bash
# Bundles the API and worker into single files for deployment. Native and
# WebAssembly packages stay external and are installed beside the bundle.
# Usage: scripts/bundle.sh <output-directory>
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(realpath -m "${1:-bundle}")"
rm -rf "$out"
npx esbuild src/server.ts src/worker.ts --bundle --platform=node --format=esm --target=node24 \
  --outdir="$out/dist" --external:sharp --external:@node-rs/argon2 --external:@electric-sql/pglite --external:pg-native \
  --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" --log-level=warning
cp -r drizzle "$out/"
OUT="$out" node -e "
const p = require('./package.json');
const keep = ['sharp', '@node-rs/argon2', '@electric-sql/pglite'];
const dependencies = Object.fromEntries(keep.map((k) => [k, p.dependencies[k]]));
require('fs').writeFileSync(process.env.OUT + '/package.json', JSON.stringify({ name: 'noodl-api-runtime', private: true, type: 'module', dependencies }, null, 2));
"
echo "Bundle written to $out. Run: npm install --omit=dev && MIGRATIONS_DIR=./drizzle node dist/server.js"
