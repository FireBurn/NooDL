#!/usr/bin/env bash
# Restores a backup into a throwaway database and checks it, without touching production.
# Usage: DRILL_ADMIN_URL=postgres://user:pass@host:5432/postgres deploy/restore-drill.sh <backup.dump>
# Afterwards, run the worker once against a real restore so that data deleted since the backup is deleted again.
set -euo pipefail
dump="${1:?backup file}"
db="noodl_restore_drill_$(date +%s)"
psql "$DRILL_ADMIN_URL" -c "create database $db"
target="${DRILL_ADMIN_URL%/*}/$db"
trap 'psql "$DRILL_ADMIN_URL" -c "drop database if exists $db" >/dev/null' EXIT
pg_restore --no-owner --no-privileges --dbname "$target" "$dump"
for table in users profiles messages media reports verification_checks staff audit_log; do
  printf '%-22s %s\n' "$table" "$(psql "$target" -tAc "select count(*) from $table")"
done
echo "Restore drill completed into $db (dropped on exit)."
