#!/usr/bin/env bash
# First HTTPS certificate for $DOMAIN (run once on the VPS, from anywhere in the repo).
# nginx won't start without a certificate, so: dummy cert -> start nginx -> real cert -> reload.
# Usage: docker/scripts/init-letsencrypt.sh          (STAGING=1 to test against LE staging first)
set -euo pipefail
cd "$(dirname "$0")/../.."

env_get() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
DOMAIN="$(env_get DOMAIN)"
EMAIL="$(env_get LETSENCRYPT_EMAIL)"
[ -n "$DOMAIN" ] || { echo "DOMAIN kosong di .env"; exit 1; }
[ -n "$EMAIL" ] || { echo "LETSENCRYPT_EMAIL kosong di .env"; exit 1; }

LIVE="docker/certs/live/$DOMAIN"
if [ -d "$LIVE" ] && [ -z "${FORCE:-}" ]; then
  echo "Sertifikat untuk $DOMAIN sudah ada ($LIVE). Jalankan dengan FORCE=1 untuk membuat ulang."
  exit 0
fi

echo "==> Sertifikat sementara untuk $DOMAIN"
mkdir -p "$LIVE"
docker compose run --rm --entrypoint "openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
  -keyout /etc/letsencrypt/live/$DOMAIN/privkey.pem \
  -out /etc/letsencrypt/live/$DOMAIN/fullchain.pem -subj /CN=localhost" certbot

echo "==> Menyalakan stack (mysql, api, web)"
docker compose up -d --build web

echo "==> Hapus sertifikat sementara"
docker compose run --rm --entrypoint "rm -rf /etc/letsencrypt/live/$DOMAIN /etc/letsencrypt/archive/$DOMAIN /etc/letsencrypt/renewal/$DOMAIN.conf" certbot

echo "==> Minta sertifikat Let's Encrypt"
STAGING_ARG=""
[ -n "${STAGING:-}" ] && STAGING_ARG="--staging"
docker compose run --rm --entrypoint "certbot certonly --webroot -w /var/www/certbot $STAGING_ARG \
  -d $DOMAIN --email $EMAIL --agree-tos --no-eff-email --rsa-key-size 4096 --non-interactive" certbot

echo "==> Reload nginx dan nyalakan renewer"
docker compose exec web nginx -s reload
docker compose up -d certbot
echo "Selesai: https://$DOMAIN"
