#!/usr/bin/env bash
# Back up the database to a timestamped SQL file (Charter §12).
#
# Requires pg_dump (Fedora: sudo dnf install postgresql). Run before every
# schema migration, and on any day you have logged trades you cannot recreate.
set -euo pipefail

if [[ -f .env.local ]]; then
  set -a; source .env.local; set +a
fi

: "${DATABASE_URL:?DATABASE_URL is not set}"

mkdir -p .snapshots
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT=".snapshots/tradevector-${STAMP}.sql"

echo "Dumping to ${OUT}…"
pg_dump "${DATABASE_URL}" --no-owner --no-privileges > "${OUT}"
gzip "${OUT}"

echo "Wrote ${OUT}.gz ($(du -h "${OUT}.gz" | cut -f1))"
echo "Restore with: gunzip -c ${OUT}.gz | psql \$DATABASE_URL"
