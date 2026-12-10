#!/usr/bin/env bash
# HTTPS certificates for qorixlab.com, www.qorixlab.com and api.qorixlab.com.
#
#   sudo bash scripts/ssl.sh you@email.com
#
# Order matters: nginx has to serve the ACME challenge over plain HTTP before
# Let's Encrypt will hand out a certificate, and the real site config needs
# that certificate to pass `nginx -t`. So: temporary HTTP config -> certificates
# -> real config.
set -euo pipefail

VPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EMAIL="${1:?usage: ssl.sh you@email.com}"
DOMAINS=(-d qorixlab.com -d www.qorixlab.com -d api.qorixlab.com)

[ "$(id -u)" = 0 ] || { echo "!! run with sudo"; exit 1; }

mkdir -p /var/www/certbot

echo "== Temporary HTTP-only config for the ACME challenge =="
cat >/etc/nginx/sites-available/qorix-bootstrap <<'CONF'
server {
    listen 80;
    listen [::]:80;
    server_name qorixlab.com www.qorixlab.com api.qorixlab.com;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 200 "bootstrap"; }
}
CONF
ln -sf /etc/nginx/sites-available/qorix-bootstrap /etc/nginx/sites-enabled/qorix-bootstrap
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "== Requesting certificates =="
certbot certonly --webroot -w /var/www/certbot "${DOMAINS[@]}" \
  -m "$EMAIL" --agree-tos -n --keep-until-expiring

echo "== Installing the real site config =="
rm -f /etc/nginx/sites-enabled/qorix-bootstrap
cp "$VPS_DIR/nginx/qorix.conf.template" /etc/nginx/sites-available/qorix
ln -sf /etc/nginx/sites-available/qorix /etc/nginx/sites-enabled/qorix
nginx -t && systemctl reload nginx

echo "== Auto-renewal =="
# certbot's own systemd timer renews twice a day; this only makes sure the
# site is reloaded after a renewal.
cat >/etc/systemd/system/qorix-renew.service <<'UNIT'
[Unit]
Description=Reload nginx after a certificate renewal

[Service]
Type=oneshot
ExecStart=/usr/sbin/nginx -s reload
UNIT
cat >/etc/systemd/system/qorix-renew.timer <<'UNIT'
[Unit]
Description=Weekly check that certificates are still valid

[Timer]
OnCalendar=weekly
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now qorix-renew.timer

echo
echo "Certificates ready. Remember the DNS A records:"
echo "  qorixlab.com          -> this server's IPv4"
echo "  www.qorixlab.com      -> this server's IPv4"
echo "  api.qorixlab.com      -> this server's IPv4"
