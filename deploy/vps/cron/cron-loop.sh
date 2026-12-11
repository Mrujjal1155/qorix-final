# Qorix background jobs on the VPS.
#
# Cloudflare ran these from its `scheduled()` trigger once a minute. Here a
# container runs the same code over HTTP:
#   * every 15s  -> /api/public/suppliers/sync  (buy watch + catalogue sync,
#                   throttled inside the endpoint)
#   * every 60s  -> /api/public/cron/run        (the full job list)
#   * every 60s  -> /api/public/suppliers/notify (delivery tick: waiting
#                   supplier orders, group alerts, payment rechecks)
# Each job gets its own separate call so a slow one never blocks the others.
#
# CRON_SECRET comes from .env (scripts/migrate.sh copies it out of the
# database's bot_settings.cron_secret row).

APP="http://qorix:3000"
i=0

while true; do
  curl -sS -m 25 -X POST \
    -H "x-cron-secret: ${CRON_SECRET}" \
    "$APP/api/public/suppliers/sync" >/dev/null 2>&1 \
    || echo "[cron] $(date -u +%FT%TZ) supplier sync call failed"

  if [ $((i % 4)) -eq 2 ]; then
    ( curl -sS -m 55 -X POST \
        -H "x-cron-secret: $CRON_SECRET" \
        "$APP/api/public/suppliers/notify" >/dev/null 2>&1 \
        || echo "[cron] $(date -u +%FT%TZ) notify tick call failed" ) &
  fi

  if [ $((i % 4)) -eq 0 ]; then
    ( curl -sS -m 110 -X POST \
      -H "x-cron-secret: ${CRON_SECRET}" \
      "$APP/api/public/cron/run" >/dev/null 2>&1 \
      || echo "[cron] $(date -u +%FT%TZ) job run call failed" ) &
  fi

  i=$((i + 1))
  sleep 15
done
