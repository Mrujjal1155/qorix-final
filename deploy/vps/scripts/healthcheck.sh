#!/usr/bin/env bash
# Checks the whole stack: containers, website, Supabase API, cron route.
#
#   bash scripts/healthcheck.sh
set -uo pipefail

VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SB="$VPS_DIR/supabase"
APP_ENV="$VPS_DIR/.env"

SITE_URL=$(grep -m1 '^SITE_URL=' "$APP_ENV" | cut -d= -f2- | tr -d '\r')
API_URL=$(grep -m1 '^SUPABASE_PUBLIC_URL=' "$APP_ENV" | cut -d= -f2- | tr -d '\r')
ANON=$(grep -m1 '^SUPABASE_ANON_KEY=' "$APP_ENV" | cut -d= -f2- | tr -d '\r')

fail=0
ok()   { echo "  ok    $1"; }
bad()  { echo "  FAIL  $1"; fail=1; }

echo "== Containers =="
for c in qorixlab-db qorixlab-auth qorixlab-rest qorixlab-storage qorixlab-kong qorixlab-qorix-1; do
  state=$(docker inspect -f '{{.State.Status}}' "$c" 2>/dev/null || echo missing)
  health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$c" 2>/dev/null || echo missing)
  if [ "$state" = "running" ] && { [ "$health" = "healthy" ] || [ "$health" = "none" ]; }; then
    ok "$c ($state/$health)"
  else
    bad "$c ($state/$health)"
  fi
done

echo "== Website =="
code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 "$SITE_URL/")
[ "$code" = "200" ] && ok "$SITE_URL/ -> $code" || bad "$SITE_URL/ -> $code"

echo "== Supabase API =="
code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 -H "apikey: $ANON" "$API_URL/rest/v1/products?select=id&limit=1")
[ "$code" = "200" ] && ok "$API_URL/rest/v1 -> $code" || bad "$API_URL/rest/v1 -> $code"

echo "== Cron route =="
# Without the secret the route must answer 401: that proves it exists and is closed.
code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 -X POST "$SITE_URL/api/public/cron/run")
[ "$code" = "401" ] && ok "cron route present and protected" || bad "cron route -> $code (expected 401)"

echo "== Database =="
if docker compose -f "$SB/docker-compose.yml" -f "$VPS_DIR/supabase-override.yml" \
     --env-file "$SB/.env" exec -T db pg_isready -U postgres >/dev/null 2>&1; then
  ok "postgres accepting connections"
else
  bad "postgres not accepting connections"
fi

echo
if [ "$fail" = 0 ]; then
  echo "All checks passed."
else
  echo "Some checks failed — see the FAIL lines above."
  exit 1
fi
