#!/usr/bin/env bash
# Points Telegram at this installation's webhook.
#
#   bash scripts/telegram-webhook.sh
#
# The app registers the webhook itself on the first request, and this endpoint
# re-registers it on demand: it can only ever point the bot at this site's own
# /api/public/telegram/webhook URL and returns no user data.
set -euo pipefail

VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE_URL=$(grep -m1 '^SITE_URL=' "$VPS_DIR/.env" | cut -d= -f2- | tr -d '\r')

echo "Registering the Telegram webhook for $SITE_URL ..."
curl -sS -m 30 "$SITE_URL/api/public/telegram/register"
echo
