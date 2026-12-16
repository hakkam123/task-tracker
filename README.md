# Task Tracker (chat-first)

Tracker tugas pribadi: tangkap task lewat Telegram/WhatsApp, diingatkan otomatis, pantau di dashboard PWA. Spesifikasi: [TASK_TRACKER_SPEC.md](TASK_TRACKER_SPEC.md).

**Status:** M1 (fondasi backend) selesai. Bot, reminder, dan dashboard menyusul.

## Struktur

```
apps/api          Fastify + Drizzle (MySQL). Modul: auth, tasks, projects, settings, dashboard
apps/web          React PWA (M4)
packages/shared   Skema zod + tipe DTO yang dipakai API dan web
docker/           Dockerfile api, compose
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
```

Tidak ada registrasi publik; user dibuat lewat CLI. Ganti password: `npm run user:create` tidak bisa menimpa, gunakan `npx tsx --env-file=.env apps/api/src/cli.ts user:password --email ...`.

## Menjalankan dengan Docker Compose

```bash
cp .env.example .env     # isi SESSION_SECRET, MYSQL_ROOT_PASSWORD, MYSQL_PASSWORD
docker compose up -d --build
docker compose exec api node dist/cli.js user:create --email kamu@example.com --name "Nama" --password '...'
curl http://127.0.0.1:3000/healthz
```

Migrasi dijalankan otomatis saat container api start (`RUN_MIGRATIONS=true`). Port api hanya di-bind ke `127.0.0.1`; nginx + HTTPS ditambahkan di M5.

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
| GET/PATCH/DELETE | `/tasks/:id` | |
| POST | `/tasks/:id/status` | `{status}` |
| POST | `/tasks/:id/snooze` | `{duration:"1h"\|"30m"\|"2d"}` atau `{until: ISO}` |
| GET | `/tasks/:id/events` | riwayat perubahan |
| GET/POST | `/projects` | `?includeArchived=true`; tiap project membawa `taskCount`, `doneCount` |
| GET/PATCH/DELETE | `/projects/:id` | PATCH `{name?, color?, archived?}`; DELETE memindah task ke Inbox |
| GET | `/dashboard/summary` | pending, due hari ini, overdue, inbox, selesai minggu ini, 5 upcoming |
| GET/PATCH | `/settings` | zona waktu, jam digest, offset reminder, quiet hours, auto-buat project |
| GET | `/healthz` | cek DB |
