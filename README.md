# Task Tracker (chat-first)

Tracker tugas pribadi: tangkap task lewat Telegram/WhatsApp, diingatkan otomatis, pantau di dashboard PWA. Spesifikasi: [TASK_TRACKER_SPEC.md](TASK_TRACKER_SPEC.md).

**Status:** M1 (backend), M2 (parser + bot Telegram), M3 (reminder), M4 (dashboard web), M5 (PWA + deploy) selesai. WhatsApp (M6) menyusul.

![Azrael, maskot bot](assets/mascot/sheet.png)

## Struktur

```
apps/api          Fastify + Drizzle (MySQL). Modul: auth, tasks, projects, settings, dashboard
apps/web          Dashboard React (Vite, Tailwind, TanStack Query)
assets/mascot     Maskot Azrael (SVG, hasil `npm run mascot`)
packages/shared   Skema zod, tipe DTO, parser tanggal Indonesia (dipakai API dan web)
docker/           Dockerfile api & web, compose, nginx, skrip certbot/backup/restore
scripts/          build-mascot.mjs (rig SVG Azrael → SVG/GIF/PNG/ikon PWA)
docs/adr/         Catatan keputusan arsitektur
```

## Menjalankan lokal (tanpa Docker)

Butuh Node 22 dan MySQL 8 (mis. Laragon).

```bash
npm install
cp .env.example .env                      # isi SESSION_SECRET (min 32 karakter)
mysql -uroot -e "CREATE DATABASE tasktracker CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
npm run db:migrate
npm run user:create -- --email kamu@example.com --name "Nama Kamu"   # password ditanya
npm run dev:api                           # http://localhost:3000/healthz
npm run dev:web                           # http://localhost:5173 (proxy /api → :3000)
```

Kalau API berjalan di port lain: `API_PROXY_TARGET=http://127.0.0.1:3100 npm run dev:web`.

Tidak ada registrasi publik; user dibuat lewat CLI. Ganti password: `npm run user:create` tidak bisa menimpa, gunakan `npx tsx --env-file=.env apps/api/src/cli.ts user:password --email ...`.

## Bot Telegram (Azrael 🦉)

1. Buka [@BotFather](https://t.me/BotFather) → `/newbot`. Nama: `Azrael`, username mis. `azraelbot` (harus diakhiri "bot"; kalau sudah dipakai, coba `azrael_task_bot`).
2. Salin token ke `.env` → `TELEGRAM_BOT_TOKEN=...`, lalu jalankan ulang `npm run dev:api`. Bot memakai long polling, jadi tidak butuh domain.
3. Foto profil: di BotFather `/setuserpic`, kirim `apps/api/assets/mascot/avatar.png`.
4. Hubungkan akunmu: `npm run pair:code -- --email kamu@example.com`, lalu kirim 6 digit kodenya ke bot (berlaku 10 menit). Cara yang lebih mudah: buka **Settings → Hubungkan Telegram** di web; kodenya tampil dengan hitung mundur dan halaman otomatis mendeteksi saat chat terhubung. Isi `VITE_TELEGRAM_BOT_USERNAME` agar muncul tombol “Buka Telegram” (deep link `t.me/<bot>?start=<kode>`). Chat yang belum terhubung diabaikan.
5. Kirim pesan biasa untuk membuat task:

```
besok jam 3 sore kirim laporan #kerja !tinggi
```

| Token | Contoh |
|---|---|
| Hari | `hari ini`, `besok`, `lusa`, `senin`, `jumat depan`, `minggu depan`, `bulan depan`, `tgl 25` |
| Tanggal | `20 des`, `20 desember 2027`, `20/12`, `20-12-27` |
| Jam | `jam 3 sore`, `jam 15`, `15.30`, `pukul 9`, `besok pagi`, `nanti sore` |
| Relatif | `dalam 2 jam`, `30 menit lagi`, `3 hari lagi` |
| Project | `#kerja` (dibuat otomatis kalau belum ada; bisa dimatikan di settings) |
| Prioritas | `!tinggi`/`!1`, `!rendah`/`!3` |

Aturan tebakan (selalu terlihat di pesan konfirmasi): tanggal tanpa jam → 09:00; jam tanpa tanggal → hari ini, atau besok kalau sudah lewat; `jam 1`–`jam 6` tanpa keterangan → sore; `jam 12 malam` → 23:59; `senin` saat hari ini Senin → Senin depan, kecuali jamnya masih di depan. Input yang ambigu (`jam 12 pagi`, `jam 2 malam`, dua tanggal sekaligus) membuat bot bertanya balik.

Perintah: `/today`, `/list [project]`, `/overdue`, `/inbox`, `/projects`, `/done <id>`, `/doing <id>`, `/snooze <id> <1h|30m|2d|besok|senin jam 9>`, `/edit <id> <teks baru>`, `/del <id>`, `/help`. Pesan konfirmasi punya tombol Selesai / Kerjakan / 1 jam / Besok.

### Fallback LLM (opsional, Groq gratis)

Kalau pesan berisi waktu yang tidak dikenali parser (mis. "sebelum maghrib", "akhir pekan") atau ambigu, bot bisa bertanya ke LLM lalu **meminta konfirmasi** sebelum menyimpan. Ambil key gratis di https://console.groq.com/keys, lalu di `.env`:

```
LLM_FALLBACK=on
GROQ_API_KEY=gsk_...
```

Pesan yang sudah dipahami parser tidak pernah dikirim ke Groq. Lihat [ADR 0002](docs/adr/0002-llm-fallback-groq.md).

## Reminder

Dikirim lewat bot (Telegram dulu, WhatsApp bila hanya itu yang terhubung). Semua jadwal disimpan di tabel `reminders`; worker memeriksa database tiap 30 detik (`REMINDER_POLL_SECONDS`), jadi restart server tidak menghilangkan reminder.

| Jenis | Kapan |
|---|---|
| Sebelum tenggat | sesuai `defaultReminderOffsets` di settings (default: H-1 jam 09:00 dan 1 jam sebelum) |
| Tepat waktu | kalau semua offset sudah lewat (mis. task dibuat mepet, atau habis di-snooze) |
| Overdue nudge | +24, +48, +72 jam setelah tenggat bila belum selesai; setelah itu masuk rekap mingguan |
| Digest harian | jam `dailyDigestTime` (default 07:00): tenggat hari ini, yang terlewat, isi Inbox |
| Rekap mingguan | Minggu 19:00: selesai vs terbuka, task yang sudah diingatkan 3×, Inbox |

Semua pesan punya tombol Selesai / Kerjakan / 1 jam / Besok. Reminder yang jatuh di `quietHours` ditunda sampai jam tenang selesai. Gagal kirim dicoba ulang (1, 5, 15 menit; maksimal 4 percobaan), error tersimpan di kolom `reminders.error`.

Jaminan: tiap reminder diklaim atomik (`UPDATE ... WHERE claimed_at IS NULL`), jadi dua proses tidak pernah mengirim baris yang sama. Klaim milik proses yang mati di tengah pengiriman dilepas setelah 2 menit. Satu-satunya kemungkinan dobel: proses mati tepat setelah Telegram menerima pesan tapi sebelum `sent_at` tertulis.

## Menjalankan dengan Docker Compose

```bash
cp .env.example .env     # isi SESSION_SECRET, MYSQL_ROOT_PASSWORD, MYSQL_PASSWORD
docker compose up -d --build
docker compose exec api node dist/cli.js user:create --email kamu@example.com --name "Nama" --password '...'
curl http://127.0.0.1:3000/healthz
```

Migrasi dijalankan otomatis saat container api start (`RUN_MIGRATIONS=true`). Port api hanya di-bind ke `127.0.0.1`; dari luar semuanya lewat nginx (lihat *Deploy ke VPS*). Service `web` butuh `DOMAIN` dan sertifikat; untuk mencoba api saja: `docker compose up -d --build api`.

## Dashboard web

- **Dashboard**: kartu sambutan dengan Azrael + carousel “Hari ini sekilas”, 4 kartu statistik (klik → Tasks terfilter), quick-add, tabel pending dengan tab per project, panel Upcoming dan Inbox (kategorikan langsung).
- **Quick-add** memakai parser yang sama dengan bot (`packages/shared`), dengan pratinjau sebelum disimpan: `besok jam 3 kirim laporan #kerja !tinggi`. `#project` yang belum ada dibuat otomatis (bisa dimatikan di Settings).
- **Tasks**: cari, filter status/project/prioritas/tenggat/rentang tanggal, urutkan, paginasi; semua filter tersimpan di URL. Klik judul → drawer untuk edit dan riwayat (“Ditandai selesai lewat Telegram”).
- **Projects**: buat, ganti nama/warna, arsip, hapus (task pindah ke Inbox), progres.
- **Calendar**: grid bulanan (Senin di kiri), titik merah untuk hari yang punya task terlewat, klik tanggal → agenda hari itu + form tambah task di tanggal tersebut. Seret task ke tanggal lain untuk memindahkan tenggat (jamnya tetap). `?m=2026-12&d=2026-12-18` di URL.
- **Settings**: hubungkan Telegram, zona waktu, jam ringkasan harian, reminder default, jam tenang, auto-buat project.
- Light/dark, responsif (sidebar jadi drawer di mobile), fokus keyboard terlihat, hormati `prefers-reduced-motion`.
- Sinkron dengan chat: data di-refetch tiap 20 detik dan saat tab kembali fokus, jadi aksi dari Telegram langsung terlihat.
- **Azrael beranimasi**: satu rig SVG (`assets/mascot/rig.svg`) dengan mood `idle`, `hello`, `celebrate`, `sleep`, `curious`, `alert`, `confused`, `shy`. Dia melambai saat menyapa, menengok saat kamu mengetik di quick-add, bingung kalau parser gagal, lompat saat task selesai, menutup mata saat kolom password dipilih, tidur saat kosong. Matanya mengikuti kursor. Semua animasi CSS, mati otomatis dengan `prefers-reduced-motion`.

### PWA & offline

Dashboard bisa di-install (Chrome/Edge: ikon *Install* di address bar; Android: *Tambahkan ke layar utama*; iOS Safari: *Share → Add to Home Screen*). Service worker (vite-plugin-pwa / Workbox):

- Aset aplikasi di-precache, jadi app terbuka tanpa jaringan.
- `GET /api/v1/*` memakai *NetworkFirst* (timeout 5 dtk): online selalu data terbaru, offline memakai respons terakhir. **Offline = baca saja**: semua perubahan ditolak di klien dengan pesan jelas dan badge "Offline" muncul di header.
- Cache API dihapus saat logout. Update app diterapkan otomatis saat halaman dibuka berikutnya.

## Deploy ke VPS (dari nol)

Asumsi: VPS Ubuntu 22.04/24.04, punya domain, dan bot Telegram memakai long polling (tidak perlu webhook).

1. **DNS**: buat record `A` (dan `AAAA` jika ada IPv6) `tasks.domainmu.com` → IP VPS. Cek: `dig +short tasks.domainmu.com`.
2. **Server**:
   ```bash
   sudo apt update && sudo apt install -y git ca-certificates curl ufw
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER && newgrp docker
   sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
   ```
3. **Kode & konfigurasi**:
   ```bash
   git clone https://github.com/hakkam123/task-tracker.git && cd task-tracker
   cp .env.example .env && chmod 600 .env
   nano .env
   ```
   Wajib diisi: `SESSION_SECRET` (`openssl rand -base64 48`), `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD`, `DOMAIN`, `LETSENCRYPT_EMAIL`, `TELEGRAM_BOT_TOKEN`, `VITE_TELEGRAM_BOT_USERNAME`, dan `NODE_ENV=production`. Opsional: `LLM_FALLBACK=groq` + `GROQ_API_KEY`.
4. **Cek kesiapan VPS** (hanya membaca, tidak mengubah apa pun): Docker, RAM/disk, isi `.env`, DNS sudah mengarah ke IP VPS, port 80/443 bebas, ufw.
   ```bash
   docker/scripts/preflight.sh
   ```
   VPS RAM 1 GB: tambahkan swap dulu supaya build image tidak kehabisan memori:
   `sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab`
5. **HTTPS + start** (sekali saja; boleh coba dulu dengan `STAGING=1` di depan):
   ```bash
   docker/scripts/init-letsencrypt.sh
   ```
   Skrip ini membuat sertifikat sementara, menyalakan mysql + api + nginx, meminta sertifikat Let's Encrypt lewat webroot, lalu reload nginx. Setelah itu container `certbot` memperbarui sertifikat otomatis (cek tiap 12 jam) dan nginx reload tiap 6 jam.
6. **User pertama** (tidak ada registrasi publik):
   ```bash
   docker compose exec api node dist/cli.js user:create --email kamu@example.com --name "Nama" --timezone Asia/Jakarta
   ```
   Buka `https://tasks.domainmu.com`, login, lalu **Settings → Hubungkan Telegram**.
7. **Avatar bot**: di @BotFather → `/setuserpic` → pilih bot → kirim `apps/api/assets/mascot/avatar.png`.
8. **Backup harian** (14 hari terakhir disimpan di `backups/`, izin 600):
   ```bash
   crontab -e
   # 15 2 * * * /home/USER/task-tracker/docker/scripts/backup.sh >> /home/USER/task-tracker/backups/backup.log 2>&1
   ```
   Restore: `docker/scripts/restore.sh backups/tasktracker-YYYYmmdd-HHMM.sql.gz` (api dihentikan selama restore). Salin `backups/` ke tempat lain secara berkala (mis. `rclone` ke Google Drive); backup di VPS yang sama tidak melindungi dari VPS hilang.

**Update versi**: `docker/scripts/deploy.sh` (backup dulu, `git merge --ff-only origin/main`, rebuild, tunggu healthy; migrasi jalan otomatis).

Stack deploy ini (image, nginx, HTTPS, proxy `/api`, backup) diuji di CI pada job `docker` dengan sertifikat self-signed untuk `localhost`.
**Log**: `docker compose logs -f api` / `web`. **Status**: `docker compose ps` (api punya healthcheck `/healthz`).

## Test

```bash
npm run lint && npm run typecheck && npm test
```

Test integrasi memakai MySQL sungguhan di `TEST_DATABASE_URL` (default `mysql://root@127.0.0.1:3306/tasktracker_test`). Database itu **di-drop dan dibuat ulang** setiap run, dan namanya wajib mengandung "test". CI (GitHub Actions) menjalankan lint, typecheck, test, dan build dengan service MySQL.

## API (`/api/v1`)

Semua route kecuali `auth/login` butuh cookie sesi (`tt_session`, httpOnly, signed). Waktu dikirim/diterima sebagai ISO-8601; disimpan UTC.

| Method | Path | Keterangan |
|---|---|---|
| POST | `/auth/login` | `{email,password}` → set cookie. Rate limit 5/menit |
| POST | `/auth/logout` | hapus sesi |
| GET | `/auth/me` | user saat ini |
| GET | `/tasks` | filter: `status=todo,doing`, `priority=high`, `project=<id>\|inbox`, `dueFrom`, `dueTo`, `overdue=true`, `q`, `sort=due\|created\|updated\|priority`, `limit`, `offset` |
| POST | `/tasks` | `{title, notes?, projectId?, priority?, status?, dueAt?}` |
| POST | `/tasks/quick` | `{text}` → diparse seperti pesan bot; `{task, projectCreated}` |
| GET/PATCH/DELETE | `/tasks/:id` | |
| POST | `/tasks/:id/status` | `{status}` |
| POST | `/tasks/:id/snooze` | `{duration:"1h"\|"30m"\|"2d"}` atau `{until: ISO}` |
| GET | `/tasks/:id/events` | riwayat perubahan |
| GET/POST | `/projects` | `?includeArchived=true`; tiap project membawa `taskCount`, `doneCount` |
| GET/PATCH/DELETE | `/projects/:id` | PATCH `{name?, color?, archived?}`; DELETE memindah task ke Inbox |
| GET | `/dashboard/summary` | pending, due hari ini, overdue, inbox, selesai minggu ini, 5 upcoming |
| GET/PATCH | `/settings` | zona waktu, jam digest, offset reminder, quiet hours, auto-buat project |
| GET | `/channels` | chat yang terhubung |
| POST | `/channels/pair` | `{channel:"telegram"\|"whatsapp"}` → kode 6 digit, berlaku 10 menit |
| DELETE | `/channels/:id` | putuskan chat |
| GET | `/healthz` | cek DB |
