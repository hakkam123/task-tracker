#!/usr/bin/env bash
# Daily MySQL dump -> backups/tasktracker-YYYYmmdd-HHMM.sql.gz, keeps the last $KEEP_DAYS days.
# Cron (as the deploy user):  15 2 * * * /path/to/task-tracker/docker/scripts/backup.sh >> /path/to/task-tracker/backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/../.."
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p backups
chmod 700 backups

out="backups/tasktracker-$(date -u +%Y%m%d-%H%M).sql.gz"
# The password stays inside the container (MYSQL_PWD from its own env), never on the host command line.
docker compose exec -T mysql sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --routines --triggers --no-tablespaces "$MYSQL_DATABASE"' \
  | gzip -9 > "$out.tmp"
# A dump that ends without the completion marker is broken: keep the old ones, fail loudly.
if ! gzip -dc "$out.tmp" | tail -n1 | grep -q "Dump completed"; then
  rm -f "$out.tmp"
  echo "$(date -u +%FT%TZ) backup GAGAL" >&2
  exit 1
fi
mv "$out.tmp" "$out"
chmod 600 "$out"
find backups -name 'tasktracker-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date -u +%FT%TZ) backup ok: $out ($(du -h "$out" | cut -f1))"
