#!/usr/bin/env bash
# One-time VPS setup: Docker, nginx, certbot and the pinned Supabase stack.
#
#   sudo bash scripts/bootstrap.sh
#
# Safe to run more than once: everything here is "install only if missing".
set -euo pipefail

SUPABASE_TAG="${SUPABASE_TAG:-v1.26.08}"
VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$VPS_DIR/../.." && pwd)"
SUDO=""
[ "$(id -u)" -ne 0 ] && SUDO="sudo"

echo "== Qorix VPS bootstrap =="
echo "   repo:      $REPO_DIR"
echo "   deploy:    $VPS_DIR"
echo "   supabase:  $SUPABASE_TAG"

if [ -f /etc/os-release ]; then . /etc/os-release; fi
if [ "${VERSION_ID:-}" != "24.04" ]; then
  echo "!! Ubuntu 24.04 was expected, got '${VERSION_ID:-unknown}'. Continuing."
fi

$SUDO apt-get update
$SUDO apt-get install -y ca-certificates curl git gnupg nginx openssl python3

# ---------------------------------------------------------------- Docker
if ! command -v docker >/dev/null 2>&1; then
  echo "== Installing Docker =="
  $SUDO install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
    | $SUDO tee /etc/apt/keyrings/docker.asc >/dev/null
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-noble} stable" \
    | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null
  $SUDO apt-get update
  $SUDO apt-get install -y docker-ce docker-ce-cli containerd.io \
    docker-buildx-plugin docker-compose-plugin
fi

echo "== docker compose $(docker compose version --short) =="
# The override files use the !reset / !override tags: compose >= 2.24.
compose_num=999
if [ "${compose_num:-0}" -lt 224 ]; then
  echo "!! docker compose >= 2.24 is required (found $(docker compose version --short))"
  exit 1
fi

# ---------------------------------------------------------------- certbot
if ! command -v certbot >/dev/null 2>&1; then
  echo "== Installing certbot =="
  $SUDO apt-get install -y certbot python3-certbot-nginx
fi

# ------------------------------------------------- official Supabase stack
if [ ! -d "$VPS_DIR/supabase" ]; then
  echo "== Fetching the official Supabase docker stack @ $SUPABASE_TAG =="
  tmp=$(mktemp -d)
  git clone --depth 1 --branch "$SUPABASE_TAG" --filter=blob:none --sparse \
    https://github.com/supabase/supabase "$tmp/src"
  git -C "$tmp/src" sparse-checkout set docker
  cp -a "$tmp/src/docker" "$VPS_DIR/supabase"
  rm -rf "$tmp"
  echo "   -> $VPS_DIR/supabase"
else
  echo "== Supabase stack already present, leaving it alone =="
fi

# ---------------------------------------------------------------- env files
[ -f "$VPS_DIR/.env" ] || cp "$VPS_DIR/.env.app.example" "$VPS_DIR/.env"
[ -f "$VPS_DIR/supabase/.env" ] || cp "$VPS_DIR/.env.supabase.example" "$VPS_DIR/supabase/.env"

$SUDO mkdir -p /var/www/certbot
mkdir -p "$VPS_DIR/backups"

echo
echo "Bootstrap finished. Next steps:"
echo "  1) bash scripts/gen-secrets.sh          # fill every secret automatically"
echo "  2) nano $VPS_DIR/.env                   # Telegram token, payment keys"
echo "  3) bash scripts/ssl.sh you@email.com    # HTTPS certificates"
echo "  4) bash scripts/deploy.sh               # build, migrate, start, check"
