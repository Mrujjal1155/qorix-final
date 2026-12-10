#!/usr/bin/env bash
# Everyday update: backup, start Supabase, apply migrations, rebuild the app,
# restart it and check that everything answers.
#
#   bash scripts/deploy.sh
set -euo pipefail

VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SB="$VPS_DIR/supabase"

echo "== 1/5 Backup =="
bash "$VPS_DIR/scripts/backup.sh" || echo "!! backup failed, continuing"

echo "== 2/5 Supabase =="
docker compose -f "$SB/docker-compose.yml" -f "$VPS_DIR/supabase-override.yml" \
  --env-file "$SB/.env" up -d
sleep 5

echo "== 3/5 Migrations =="
bash "$VPS_DIR/scripts/migrate.sh"

echo "== 4/5 App =="
docker compose -f "$VPS_DIR/docker-compose.yml" --env-file "$VPS_DIR/.env" build
docker compose -f "$VPS_DIR/docker-compose.yml" --env-file "$VPS_DIR/.env" up -d

echo "== 5/5 Health =="
sleep 10
bash "$VPS_DIR/scripts/healthcheck.sh"
bash "$VPS_DIR/scripts/telegram-webhook.sh" || echo "!! webhook registration failed — check TELEGRAM_BOT_TOKEN"

echo
echo "Deploy finished."
