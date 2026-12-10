#!/usr/bin/env bash
# Restore a backup taken by scripts/backup.sh.
#
#   bash scripts/restore.sh backups/qorix-20261208-120000.dump.gz [storage-backup.tgz]
#
# WARNING: this overwrites the data that is in the database right now.
set -euo pipefail

VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SB="$VPS_DIR/supabase"
DUMP="${1:?usage: restore.sh <dump.gz> [storage.tgz]}"
STORAGE_TGZ="${2:-}"

[ -f "$DUMP" ] || { echo "!! no such file: $DUMP"; exit 1; }

echo "This REPLACES the current database with:"
echo "   $DUMP"
printf 'Type YES to continue: '
read -r answer
[ "$answer" = "YES" ] || { echo "cancelled"; exit 1; }

echo "== Stopping the app (nothing may write while we restore) =="
docker compose -f "$VPS_DIR/docker-compose.yml" --env-file "$VPS_DIR/.env" stop qorix || true

echo "== Restoring database =="
tmp=$(mktemp)
gzip -dc "$DUMP" > "$tmp"
docker compose -f "$SB/docker-compose.yml" -f "$VPS_DIR/supabase-override.yml" \
  --env-file "$SB/.env" \
  exec -T db pg_restore -U postgres -d postgres --clean --if-exists --no-owner < "$tmp"
rm -f "$tmp"

if [ -n "$STORAGE_TGZ" ]; then
  echo "== Restoring uploaded files =="
  [ -f "$STORAGE_TGZ" ] || { echo "!! no such file: $STORAGE_TGZ"; exit 1; }
  rm -rf "$SB/volumes/storage"
  tar -xzf "$STORAGE_TGZ" -C "$SB/volumes"
fi

echo "== Restarting =="
docker compose -f "$SB/docker-compose.yml" -f "$VPS_DIR/supabase-override.yml" \
  --env-file "$SB/.env" restart storage || true
docker compose -f "$VPS_DIR/docker-compose.yml" --env-file "$VPS_DIR/.env" up -d
bash "$VPS_DIR/scripts/healthcheck.sh"
