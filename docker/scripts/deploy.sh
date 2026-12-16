#!/usr/bin/env bash
# Update the running stack to the latest main (on the VPS). Migrations run when the api starts.
# Usage: docker/scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

git fetch --quiet origin
if [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ]; then
  echo "Sudah versi terbaru ($(git rev-parse --short HEAD))."
  exit 0
fi
echo "==> Backup dulu sebelum update"
docker/scripts/backup.sh
echo "==> $(git rev-parse --short HEAD) -> $(git rev-parse --short origin/main)"
git log --oneline HEAD..origin/main
git merge --ff-only origin/main
docker compose up -d --build --wait api web
docker image prune -f >/dev/null
docker compose ps
echo "Selesai."
