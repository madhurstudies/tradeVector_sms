#!/usr/bin/env bash
# Back up a database to a timestamped SQL file (Charter §12, deployment.md §6).
#
#   npm run db:snapshot                  # whatever DATABASE_URL points at
#                                        #   (your shell, else .env.local — the dev branch)
#   npm run db:snapshot -- production    # a named Neon branch, via neonctl
#
# The branch form is how you back up production: neonctl fetches the
# connection string and hands it straight to pg_dump, so the production URL
# never appears on a command line, in shell history, or in .env.local.
#
# Requires pg_dump (Fedora: sudo dnf install postgresql) and, for the branch
# form, an authenticated neonctl (`neonctl auth`). Run before every schema
# migration, and on any day you have logged trades you cannot recreate.
set -euo pipefail

BRANCH="${1:-}"

if [[ -n "${BRANCH}" ]]; then
  command -v neonctl >/dev/null || { echo "neonctl is not installed" >&2; exit 1; }
  DATABASE_URL=$(neonctl connection-string "${BRANCH}")
  SOURCE="Neon branch '${BRANCH}' (via neonctl)"
  LABEL="${BRANCH}-"
elif [[ -n "${DATABASE_URL:-}" ]]; then
  SOURCE="DATABASE_URL from the environment"
  LABEL=""
elif [[ -f .env.local ]]; then
  set -a; source .env.local; set +a
  SOURCE="DATABASE_URL from .env.local"
  LABEL=""
fi

: "${DATABASE_URL:?DATABASE_URL is not set — pass a branch name or set it in .env.local}"

mkdir -p .snapshots
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT=".snapshots/tradevector-${LABEL}${STAMP}.sql"

echo "Source: ${SOURCE}"
echo "Dumping to ${OUT}…"
pg_dump "${DATABASE_URL}" --no-owner --no-privileges > "${OUT}"
gzip "${OUT}"

echo "Wrote ${OUT}.gz ($(du -h "${OUT}.gz" | cut -f1))"
echo "Restore with: gunzip -c ${OUT}.gz | psql \"\$DATABASE_URL\""
