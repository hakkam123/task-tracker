#!/usr/bin/env bash
# Restore a dump made by backup.sh. Stops the api while restoring so nothing writes in between.
# Usage: docker/scripts/restore.sh backups/tasktracker-20261216-0215.sql.gz
set -euo pipefail
cd "$(dirname "$0")/../.."
file="${1:?pakai: restore.sh backups/<file>.sql.gz}"
[ -f "$file" ] || { echo "File tidak ada: $file"; exit 1; }

read -r -p "Ini MENIMPA database sekarang dengan $file. Lanjut? (ketik ya) " ok
[ "$ok" = "ya" ] || { echo "Batal."; exit 1; }

docker compose stop api
gzip -dc "$file" | docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot "$MYSQL_DATABASE"'
docker compose start api
echo "Restore selesai dari $file"
