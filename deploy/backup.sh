#!/usr/bin/env bash
# Logical backup of the NooDL database. Run from a trusted host with PostgreSQL client tools.
# Usage: DATABASE_URL=... deploy/backup.sh <output-directory>
# The file holds personal data: store it encrypted, with the same access controls as the database.
# Not yet run: the development machine has no pg_dump (a cold-copy drill was run instead, see docs/RUNBOOK.md).
set -euo pipefail
out="${1:?output directory}"
mkdir -p "$out"
file="$out/noodl-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --no-owner --no-privileges --file "$file" "$DATABASE_URL"
echo "$file"
