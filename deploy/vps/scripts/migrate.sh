#!/usr/bin/env bash
# Applies every database migration to the Supabase database on this VPS.
#
#   bash scripts/migrate.sh
#
# * runs supabase/migrations/*.sql and db/*.sql together in true date order
#   (some db/*.sql files create objects that later migrations depend on)
# * skips files already applied (tracked in qorix_deploy.applied_migrations)
# * rewrites the old production domain to the in-docker app URL, because the
#   pg_cron jobs call the app over the docker network instead of over HTTPS
# * creates the storage bucket the app uploads product images to
# * copies bot_settings.cron_secret into the app .env for the cron container
set -euo pipefail

VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$VPS_DIR/../.." && pwd)"
SB="$VPS_DIR/supabase"
OLD_DOMAIN="https://qorixlab.com"
APP_URL_IN_DOCKER="http://qorix:3000"

compose() {
  docker compose -f "$SB/docker-compose.yml" -f "$VPS_DIR/supabase-override.yml" \
    --env-file "$SB/.env" "$@"
}

[ -d "$SB" ] || { echo "!! $SB missing — run scripts/bootstrap.sh first"; exit 1; }

echo "== Waiting for the database =="
ok=0
for _ in $(seq 1 60); do
  if compose exec -T db pg_isready -U postgres >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
[ "$ok" = 1 ] || { echo "!! database is not accepting connections yet"; exit 1; }

compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
create schema if not exists qorix_deploy;
create table if not exists qorix_deploy.applied_migrations(
  name text primary key,
  applied_at timestamptz not null default now()
);
SQL

apply() {
  local f="$1" name tmp
  name="$(basename "$f")"
  if compose exec -T db psql -tA -U postgres -d postgres \
       -c "select 1 from qorix_deploy.applied_migrations where name = '$name'" </dev/null \
       | grep -q '^1$'; then
    echo "   skip  $name"
    return 0
  fi
  tmp=$(mktemp)
  sed "s|$OLD_DOMAIN|$APP_URL_IN_DOCKER|g" "$f" > "$tmp"
  echo "   apply $name"
  if ! compose exec -T db psql -v ON_ERROR_STOP=1 --single-transaction -U postgres -d postgres -f - < "$tmp"; then
    echo "!! $name failed — stopping so nothing half-applied is missed"
    rm -f "$tmp"
    exit 1
  fi
  compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d postgres \
    -c "insert into qorix_deploy.applied_migrations(name) values ('$name') on conflict do nothing" </dev/null
  rm -f "$tmp"
}

echo "== Migrations (supabase/migrations + db, in true date order) =="
LIST=$(mktemp)
{
  for f in "$REPO_DIR"/supabase/migrations/*.sql; do
    printf '%s\t%s\n' "$(basename "$f" | cut -c1-14)" "$f"
  done
  for f in "$REPO_DIR"/db/*.sql; do
    printf '%s\t%s\n' "$(basename "$f" | tr -d '-' | cut -c1-8)000000" "$f"
  done
} | sort -k1,1 | cut -f2- > "$LIST"
while IFS= read -r f <&3; do apply "$f"; done 3< "$LIST"
rm -f "$LIST"

echo "== Storage bucket =="
compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
insert into storage.buckets (id, name, public)
values ('public-images', 'public-images', true)
on conflict (id) do nothing;
SQL

echo "== Cron secret =="
CS=$(compose exec -T db psql -tA -U postgres -d postgres \
      -c "select value from public.bot_settings where key = 'cron_secret'" | tr -d '\r\n ')
if [ -n "$CS" ]; then
  python3 - "$VPS_DIR/.env" "$CS" <<'PY'
import sys
path, value = sys.argv[1], sys.argv[2]
lines = open(path).read().split("\n")
out, done = [], False
for line in lines:
    if line.startswith("CRON_SECRET="):
        out.append(f"CRON_SECRET={value}"); done = True
    else:
        out.append(line)
if not done:
    out.append(f"CRON_SECRET={value}")
open(path, "w").write("\n".join(out))
PY
  echo "   CRON_SECRET written to .env"
else
  echo "!! cron_secret not found in bot_settings — the cron container cannot authenticate"
fi

echo
echo "Migrations complete."
