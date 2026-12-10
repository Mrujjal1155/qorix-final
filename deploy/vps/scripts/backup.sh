#!/usr/bin/env bash
# Backup: database dump + uploaded files. Keeps 14 days locally.
#
#   bash scripts/backup.sh
#
# Off-site copy: put a remote in `rclone` (e.g. a Google Drive or Backblaze
# remote called `offsite`) and set OFFSITE_REMOTE=offsite:qorix-backups in
# .env — every backup is then pushed there too.
set -euo pipefail

VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SB="$VPS_DIR/supabase"
BACKUPS="$VPS_DIR/backups"
STAMP=$(date -u +%Y%m%d-%H%M%S)
OFFSITE_REMOTE="${OFFSITE_REMOTE:-}"

mkdir -p "$BACKUPS"

echo "== Database dump =="
docker compose -f "$SB/docker-compose.yml" -f "$VPS_DIR/supabase-override.yml" \
  --env-file "$SB/.env" \
  exec -T db pg_dump -U postgres -d postgres --no-owner --format=custom \
  > "$BACKUPS/qorixlab-$STAMP.dump"
gzip -f "$BACKUPS/qorixlab-$STAMP.dump"
echo "   $(du -h "$BACKUPS/qorixlab-$STAMP.dump.gz" | cut -f1)  qorixlab-$STAMP.dump.gz"

echo "== Uploaded files =="
if [ -d "$SB/volumes/storage" ]; then
  tar -czf "$BACKUPS/storage-$STAMP.tgz" -C "$SB/volumes" storage
  echo "   $(du -h "$BACKUPS/storage-$STAMP.tgz" | cut -f1)  storage-$STAMP.tgz"
fi

# Off-site copy (skipped when no remote is configured).
if [ -n "$OFFSITE_REMOTE" ] && command -v rclone >/dev/null 2>&1; then
  rclone copy "$BACKUPS/qorixlab-$STAMP.dump.gz" "$OFFSITE_REMOTE"
  [ -f "$BACKUPS/storage-$STAMP.tgz" ] && rclone copy "$BACKUPS/storage-$STAMP.tgz" "$OFFSITE_REMOTE"
  echo "   pushed to $OFFSITE_REMOTE"
else
  echo "   off-site copy skipped (set OFFSITE_REMOTE in .env and install rclone)"
fi

echo "== Old backups =="
find "$BACKUPS" -name 'qorixlab-*.dump.gz' -mtime +14 -delete
find "$BACKUPS" -name 'storage-*.tgz'   -mtime +14 -delete
echo "   kept the last 14 days"
