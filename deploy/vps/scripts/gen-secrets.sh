#!/usr/bin/env bash
# Fills every secret in supabase/.env and the app .env with strong random
# values, and derives the two Supabase API keys from the JWT secret.
#
#   bash scripts/gen-secrets.sh
#
# Existing non-empty values are kept, so running it twice is harmless.
set -euo pipefail

VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SB_ENV="$VPS_DIR/supabase/.env"
APP_ENV="$VPS_DIR/.env"

SITE_URL="${SITE_URL:-https://qorixlab.com}"
API_URL="${API_URL:-https://api.qorixlab.com}"

for f in "$SB_ENV" "$APP_ENV"; do
  [ -f "$f" ] || { echo "!! missing $f — run scripts/bootstrap.sh first"; exit 1; }
done

# ---------------------------------------------------------------- helpers
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

# HS256 JWT signed with the Supabase JWT secret — exactly what the stack's
# ANON_KEY / SERVICE_ROLE_KEY are.
make_jwt() {
  local role="$1" secret="$2" iat exp hdr pl sig
  iat=$(date +%s)
  exp=$((iat + 60 * 60 * 24 * 3650))          # ~10 years
  hdr=$(printf '%s' '{"alg":"HS256","typ":"JWT"}' | b64url)
  pl=$(printf '%s' "{\"role\":\"$role\",\"iss\":\"supabase\",\"iat\":$iat,\"exp\":$exp}" | b64url)
  sig=$(printf '%s' "$hdr.$pl" | openssl dgst -sha256 -hmac "$secret" -binary | b64url)
  printf '%s.%s.%s' "$hdr" "$pl" "$sig"
}

set_kv() { # file key value
  python3 - "$1" "$2" "$3" <<'PY'
import sys
path, key, value = sys.argv[1], sys.argv[2], sys.argv[3]
lines = open(path).read().split("\n")
out, done = [], False
for line in lines:
    if line.startswith(key + "="):
        out.append(f"{key}={value}"); done = True
    else:
        out.append(line)
if not done:
    out.append(f"{key}={value}")
open(path, "w").write("\n".join(out))
PY
}

get_kv() { # file key
  grep -m1 "^$2=" "$1" 2>/dev/null | cut -d= -f2- || true
}

# Only replaces the value when it is still empty or still the shipped default.
fill() { # file key generator
  local f="$1" k="$2" gen="$3" cur
  cur="$(get_kv "$f" "$k")"
  case "$cur" in
    ""|your-*|CHANGE_*|this_password*|supabaserealtime|625729a08b95bf1b7ff351a663f3a23c|850181e4652dd023b7a98c58ae0d2d34bd487ee0cc3254aed6eda37307425907|UpNVntn3cDxHJpq99YMc1T1AQgQpc8kfYTuRgBiYa15BLrx8etQoXz3gZv1/u2oq)
      set_kv "$f" "$k" "$(eval "$gen")"; echo "   + $k" ;;
    *) echo "   = $k (kept)" ;;
  esac
}

echo "== Supabase secrets =="
fill "$SB_ENV" POSTGRES_PASSWORD       'openssl rand -hex 24'
fill "$SB_ENV" JWT_SECRET              'openssl rand -hex 32'
fill "$SB_ENV" SECRET_KEY_BASE         'openssl rand -base64 48'
fill "$SB_ENV" REALTIME_DB_ENC_KEY     'openssl rand -hex 8'
fill "$SB_ENV" VAULT_ENC_KEY           'openssl rand -hex 16'
fill "$SB_ENV" PG_META_CRYPTO_KEY      'openssl rand -hex 16'
fill "$SB_ENV" LOGFLARE_PUBLIC_ACCESS_TOKEN  'openssl rand -hex 24'
fill "$SB_ENV" LOGFLARE_PRIVATE_ACCESS_TOKEN 'openssl rand -hex 24'
fill "$SB_ENV" DASHBOARD_PASSWORD      'openssl rand -hex 16'
fill "$SB_ENV" POOLER_TENANT_ID        'echo qorixlab'
fill "$SB_ENV" S3_PROTOCOL_ACCESS_KEY_ID     'openssl rand -hex 16'
fill "$SB_ENV" S3_PROTOCOL_ACCESS_KEY_SECRET 'openssl rand -hex 16'

# The API keys must be signed by the JWT secret that is now in the file.
JWT="$(get_kv "$SB_ENV" JWT_SECRET)"
ANON="$(make_jwt anon "$JWT")"
SERVICE="$(make_jwt service_role "$JWT")"
set_kv "$SB_ENV" ANON_KEY "$ANON"
set_kv "$SB_ENV" SERVICE_ROLE_KEY "$SERVICE"
echo "   + ANON_KEY / SERVICE_ROLE_KEY (signed with JWT_SECRET)"

# Public URLs of this installation.
set_kv "$SB_ENV" SITE_URL "$SITE_URL"
set_kv "$SB_ENV" API_EXTERNAL_URL "$API_URL"
set_kv "$SB_ENV" SUPABASE_PUBLIC_URL "$API_URL"
set_kv "$SB_ENV" COMPOSE_PROJECT_NAME "qorixlab-supabase"

echo "== App environment =="
set_kv "$APP_ENV" SUPABASE_PUBLISHABLE_KEY "$ANON"
set_kv "$APP_ENV" SB_PUBLISHABLE_KEY "$ANON"
set_kv "$APP_ENV" SUPABASE_ANON_KEY "$ANON"
set_kv "$APP_ENV" SUPABASE_SERVICE_ROLE_KEY "$SERVICE"
set_kv "$APP_ENV" SB_SERVICE_ROLE_KEY "$SERVICE"
set_kv "$APP_ENV" SITE_URL "$SITE_URL"
set_kv "$APP_ENV" PRODUCTION_SITE_URL "$SITE_URL"
set_kv "$APP_ENV" SUPABASE_PUBLIC_URL "$API_URL"
echo "   + Supabase keys copied into the app .env"

fill "$APP_ENV" TELEGRAM_WEBHOOK_SECRET 'openssl rand -hex 32'
fill "$APP_ENV" ORDER_DOWNLOAD_SECRET   'openssl rand -hex 32'
fill "$APP_ENV" ORDER_LINK_SECRET       'openssl rand -hex 32'
fill "$APP_ENV" QORIX_API_KEY           'openssl rand -hex 32'

echo
echo "Done. Now put the real values into $APP_ENV:"
echo "  TELEGRAM_BOT_TOKEN, payment/supplier keys, RESEND_API_KEY"
