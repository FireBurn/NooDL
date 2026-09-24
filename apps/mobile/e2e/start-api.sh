#!/usr/bin/env bash
# Starts a throwaway, seeded API for end-to-end tests on port 4100.
set -euo pipefail
cd "$(dirname "$0")/../../api"
export APP_ENV=development PORT=4100 HOST=localhost \
  PGLITE_DIR=.data/e2e/pglite STORAGE_DIR=.data/e2e/storage \
  PUBLIC_API_URL=http://localhost:4100 WEB_APP_URL=http://localhost:8181 \
  WEB_ORIGINS=http://localhost:8181 LOG_LEVEL=warn
rm -rf .data/e2e
node --import tsx src/seed.ts > /dev/null
exec node --import tsx src/server.ts
