#!/usr/bin/env bash
# Checks the VPS before the first deploy. Read-only: changes nothing.
# Usage (on the VPS, in the repo): docker/scripts/preflight.sh
set -uo pipefail
cd "$(dirname "$0")/../.."

fail=0
ok()   { printf '  \033[32mOK\033[0m   %s\n' "$1"; }
bad()  { printf '  \033[31mGAGAL\033[0m %s\n' "$1"; fail=1; }
warn() { printf '  \033[33mCEK\033[0m  %s\n' "$1"; }
env_get() { grep -E "^$1=" .env 2>/dev/null | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

echo "Sistem"
. /etc/os-release 2>/dev/null && ok "OS: ${PRETTY_NAME:-?}"
mem=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
[ "$mem" -ge 900 ] && ok "RAM ${mem} MB" || warn "RAM ${mem} MB (disarankan >= 1 GB; tambah swap kalau build gagal)"
disk=$(df -Pm . | awk 'NR==2 {print $4}')
[ "$disk" -ge 3000 ] && ok "Disk kosong ${disk} MB" || bad "Disk kosong ${disk} MB (butuh >= 3 GB untuk image)"

echo "Docker"
if command -v docker >/dev/null; then
  ok "$(docker --version)"
  docker compose version >/dev/null 2>&1 && ok "$(docker compose version)" || bad "docker compose plugin tidak ada"
  docker info >/dev/null 2>&1 && ok "user ini bisa menjalankan docker" || bad "tidak bisa akses docker (jalankan: sudo usermod -aG docker \$USER, lalu login ulang)"
else
  bad "docker belum terpasang (curl -fsSL https://get.docker.com | sudo sh)"
fi

echo ".env"
if [ -f .env ]; then
  perm=$(stat -c %a .env)
  [ "$perm" = 600 ] && ok ".env izin 600" || warn ".env izin $perm (sebaiknya: chmod 600 .env)"
  for k in SESSION_SECRET MYSQL_ROOT_PASSWORD MYSQL_PASSWORD DOMAIN LETSENCRYPT_EMAIL TELEGRAM_BOT_TOKEN; do
    v=$(env_get "$k")
    if [ -z "$v" ]; then bad "$k kosong"
    elif printf '%s' "$v" | grep -qiE 'change-me|example\.com'; then bad "$k masih nilai contoh"
    else ok "$k terisi"; fi
  done
  [ "$(env_get SESSION_SECRET | wc -c)" -gt 32 ] || bad "SESSION_SECRET harus >= 32 karakter"
  [ "$(env_get NODE_ENV)" = production ] && ok "NODE_ENV=production" || warn "NODE_ENV bukan production"
else
  bad ".env belum ada (cp .env.example .env)"
fi

echo "Jaringan"
domain=$(env_get DOMAIN)
if [ -n "$domain" ]; then
  myip=$(curl -fsS4 --max-time 5 https://api.ipify.org 2>/dev/null || echo "?")
  dnsip=$(getent ahostsv4 "$domain" 2>/dev/null | awk 'NR==1 {print $1}')
  if [ -z "$dnsip" ]; then bad "DNS $domain belum mengarah ke mana-mana"
  elif [ "$dnsip" = "$myip" ]; then ok "DNS $domain -> $dnsip (IP VPS ini)"
  else bad "DNS $domain -> $dnsip, tapi IP VPS ini $myip (pakai Cloudflare? matikan proxy/awan oranye dulu)"; fi
fi
for p in 80 443; do
  if ss -ltnH "( sport = :$p )" 2>/dev/null | grep -q .; then
    owner=$(sudo -n ss -ltnpH "( sport = :$p )" 2>/dev/null | grep -o 'users:(("[^"]*' | cut -d'"' -f2 | head -1)
    case "$owner" in docker-proxy) ok "port $p dipakai docker (stack ini sudah jalan?)";; *) bad "port $p sudah dipakai ${owner:-proses lain} (apache/nginx bawaan? sudo systemctl disable --now apache2 nginx)";; esac
  else ok "port $p bebas"; fi
done
if command -v ufw >/dev/null && sudo -n ufw status 2>/dev/null | grep -q "Status: active"; then
  sudo -n ufw status | grep -qE '^(80|443)(/tcp)? +ALLOW' && ok "ufw mengizinkan 80/443" || bad "ufw aktif tapi 80/443 belum dibuka"
fi

echo
[ $fail = 0 ] && echo "Siap. Lanjut: docker/scripts/init-letsencrypt.sh" || echo "Perbaiki yang GAGAL dulu."
exit $fail
