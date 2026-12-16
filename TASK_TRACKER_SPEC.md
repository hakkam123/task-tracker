# Personal Task Tracker (chat-first) — Spesifikasi untuk Claude Code

> Cara pakai: taruh file ini di root repo (atau salin isinya ke `CLAUDE.md`), lalu minta agent:
> "Baca TASK_TRACKER_SPEC.md. Kerjakan milestone satu per satu mulai M1. Setelah tiap milestone, jalankan test, commit, lalu berhenti dan laporkan."

## 1. Masalah & tujuan

Pemilik sering lupa tugas dan lupa tugas itu sudah sampai mana. Sistem ini harus:

1. **Menangkap task secepat mungkin** lewat chat Telegram dan WhatsApp, tanpa buka aplikasi.
2. **Mengingatkan** otomatis supaya tidak ada yang terlewat.
3. **Menampilkan status** di dashboard web ala TMS Timedoor (PWA, bisa dipasang di HP).

Proyek pribadi, satu pengguna dulu (skema tetap disiapkan untuk multi-user). Prioritas: ringan, murah, gampang dirawat.

## 2. Stack (sudah diputuskan)

| Lapisan | Pilihan | Catatan |
|---|---|---|
| Backend | Node.js 22 + TypeScript + Fastify | satu proses, ringan |
| Database | MySQL 8 (atau MariaDB) | semua waktu disimpan UTC |
| ORM/migrasi | Drizzle ORM + drizzle-kit (atau Knex) | migrasi wajib di repo |
| Frontend | React + Vite + TypeScript + Tailwind | PWA via `vite-plugin-pwa` |
| Data fetching | TanStack Query | |
| Telegram | grammY | mulai dengan long polling (tidak butuh domain) |
| WhatsApp | lihat bagian 6 | ada trade-off, jangan asal pilih |
| Scheduler | loop polling DB tiap 30 detik di dalam proses | tahan restart, tanpa Redis |
| Deploy | Docker Compose (app + mysql) di server sendiri, nginx + HTTPS | PWA wajib HTTPS |

Zona waktu tampilan default: `Asia/Jakarta`. Simpan di DB sebagai UTC.

## 3. Struktur repo yang disarankan

```
/apps/api        Fastify, adapters, scheduler, parser
/apps/web        React PWA
/packages/shared tipe dan skema zod yang dipakai bersama
/docker          compose, nginx, backup script
```

## 4. Model data (MySQL)

- `users`: id, name, email, password_hash, timezone (default Asia/Jakarta), created_at
- `channel_identities`: id, user_id, channel (`telegram` | `whatsapp`), external_id, verified_at. Hanya identitas terverifikasi yang boleh membuat task.
- `projects`: id, user_id, name, color, archived_at
- `tasks`: id, user_id, project_id (nullable, null = Inbox), title, notes, priority (`low`|`normal`|`high`), status (`todo`|`doing`|`waiting`|`done`|`cancelled`), due_at (UTC, nullable), source (`telegram`|`whatsapp`|`web`), recurrence_rule (nullable, fase 2), created_at, updated_at, completed_at
- `task_events`: id, task_id, type (`created`|`status_changed`|`edited`|`snoozed`|`reminded`|`done`), payload JSON, created_at. Ini jawaban untuk masalah "lupa track kemana": setiap perubahan tercatat dan tampil sebagai riwayat per task.
- `reminders`: id, task_id, remind_at (UTC), kind (`before_due`|`overdue`|`custom`), channel, claimed_at, sent_at, error
- `settings`: user_id, daily_digest_time (default 07:00), default_reminder_offsets (default: H-1 jam 09:00 dan 1 jam sebelum due), quiet_hours

Index penting: `tasks(user_id, status, due_at)`, `reminders(sent_at, remind_at)`.

## 5. Input task lewat chat

### 5.1 Teks bebas = task baru
Pesan biasa langsung jadi task. Token opsional (urutan bebas):

- Waktu: `besok`, `lusa`, `hari ini`, `senin`, `jumat depan`, `20 des`, `20/12`, `jam 3 sore`, `15.30`, `dalam 2 jam`, `2 jam lagi`
- Project: `#kerja`, `#timedoor`. Kalau belum ada, tanyakan atau buat otomatis (pilih salah satu, jadikan setting).
- Prioritas: `!tinggi`, `!rendah` (atau `!1`, `!3`)

Contoh: `besok jam 3 sore kirim laporan jurnal #timedoor !tinggi`
→ task "kirim laporan jurnal", due besok 15:00 WIB, project Timedoor, prioritas tinggi.

Tanpa tanggal → masuk Inbox tanpa due. Bot membalas konfirmasi singkat berisi ID, judul, due, project, dan tombol/perintah cepat.

### 5.2 Perintah
`/today`, `/list [project]`, `/overdue`, `/done <id>`, `/doing <id>`, `/snooze <id> <1h|besok|2d>`, `/edit <id> <teks baru>`, `/del <id>`, `/projects`, `/inbox`, `/help`. Di Telegram sediakan inline keyboard untuk Done / Snooze / Doing pada pesan konfirmasi dan pesan reminder. Di WhatsApp pakai balasan teks (`done 12`).

### 5.3 Parser tanggal
- Library populer seperti chrono-node tidak mendukung bahasa Indonesia dengan baik, jadi buat parser berbasis aturan sendiri untuk format di atas, lengkap dengan unit test (target 40+ kasus, termasuk tepi: jam 12 malam, "minggu depan", hari yang sama sudah lewat).
- Fase 2 (opsional, di balik feature flag): fallback ke LLM hanya kalau parser rule-based gagal. Default OFF supaya tetap gratis.
- Kalau ambigu, bot bertanya balik, jangan menebak diam-diam.

### 5.4 Keamanan chat
- Pairing: di web, user klik "Hubungkan Telegram/WhatsApp" → muncul kode 6 digit → kirim ke bot → identitas terverifikasi. Pesan dari identitas lain diabaikan.
- Abstraksi `ChannelAdapter { send(), onMessage(), supportsButtons }` supaya logika task tidak tahu soal Telegram/WhatsApp.

## 6. WhatsApp: keputusan yang perlu dibuat pemilik

Dua jalur, dua-duanya punya konsekuensi:

1. **WhatsApp Cloud API resmi (Meta)**: stabil dan tidak berisiko diblokir, tapi butuh akun Meta Business + nomor khusus. Pesan masuk dari user membuka jendela 24 jam untuk balasan bebas. **Reminder yang dikirim bot di luar jendela itu harus memakai template yang disetujui Meta dan biasanya berbayar per pesan.** Verifikasi harga dan aturan terbaru di dokumentasi Meta sebelum memutuskan.
2. **Library tidak resmi (mis. Baileys, whatsapp-web.js)**: gratis dan tanpa batas jendela, tapi melanggar ToS WhatsApp, ada risiko nomor diblokir, dan bisa rusak saat WhatsApp update. Kalau dipilih, **pakai nomor cadangan, jangan nomor utama.**

Rekomendasi: bangun **Telegram dulu sebagai kanal utama untuk reminder** (gratis, stabil). WhatsApp jadi kanal input tambahan. Implementasikan WhatsApp di milestone terakhir di belakang `ChannelAdapter`, jalur dipilih lewat env `WHATSAPP_DRIVER=cloud|baileys|off`.

## 7. Reminder & scheduler

- Saat task dibuat/diubah due-nya, hitung dan simpan baris `reminders` sesuai `default_reminder_offsets`.
- Worker tiap 30 detik: ambil reminder `remind_at <= now AND sent_at IS NULL AND claimed_at IS NULL`, lalu **klaim secara atomik** (`UPDATE ... SET claimed_at=NOW() WHERE id=? AND claimed_at IS NULL`, cek affected rows) supaya tidak terkirim ganda. Kirim, isi `sent_at`; kalau gagal isi `error` dan retry dengan backoff (maks 3 kali).
- Setelah restart server, reminder yang terlewat tetap terkirim (karena berbasis DB, bukan timer di memori).
- **Daily digest** tiap hari jam `daily_digest_time`: daftar due hari ini, overdue, dan task Inbox yang belum dikategorikan.
- **Overdue nudge**: task lewat due dan belum done diingatkan ulang (default tiap 24 jam, maksimal 3 kali, lalu masuk laporan mingguan).
- **Weekly review** (Minggu malam): ringkasan selesai vs tertunda dan Inbox yang menumpuk.
- Hormati `quiet_hours`; reminder yang jatuh di jam itu ditunda ke akhir quiet hours.
- Aksi dari pesan reminder (Done / Snooze 1j / Besok) harus berfungsi langsung.

## 8. Dashboard web (React PWA), terinspirasi TMS Timedoor

Tata letak mengikuti dashboard TMS: sidebar kiri, kartu sambutan, kartu statistik, tabel pending, panel kanan upcoming.

**Sidebar:** Dashboard, Tasks, Projects, Calendar (fase 2), Settings. Toggle terang/gelap dan pemilih zona waktu di header.

**Dashboard:**
1. Kartu sambutan: tanggal, "Hai, <nama>", kartu *Today at a glance* (contoh: "3 task hari ini, 1 overdue, 5 di Inbox"), bisa berupa carousel.
2. Kartu statistik: Pending, Due hari ini, Overdue, Selesai minggu ini.
3. **Pending tasks**: tabel dengan tab per project (Inbox, Kerja, Pribadi, dst.). Kolom: judul, project, status, due (warna merah bila overdue), prioritas, aksi cepat (done, doing, snooze).
4. Panel kanan **Upcoming**: 3–5 task terdekat dengan tanggal dan jam, plus tombol "Lihat semua".
5. Panel **Inbox**: task yang belum punya project/due, dengan aksi cepat "kategorikan".

**Halaman Tasks:** filter (status, project, prioritas, rentang due), pencarian, edit inline, drawer detail dengan **riwayat `task_events`**.
**Halaman Projects:** CRUD, warna, arsip, progres (done/total).
**Settings:** hubungkan Telegram/WhatsApp (pairing), jam digest, offset reminder, quiet hours, zona waktu.

**PWA:** manifest, ikon, service worker, bisa dipasang di layar utama, tampilan offline untuk data terakhir (read-only). Web push opsional di fase 2.

Auth: login email+password (argon2), sesi cookie httpOnly. Satu user cukup; jangan buka registrasi publik (buat user lewat CLI seed).

## 9. API (ringkas)

REST di `/api/v1`: `auth/*`, `tasks` (CRUD + filter), `tasks/:id/events`, `tasks/:id/status`, `tasks/:id/snooze`, `projects`, `dashboard/summary`, `channels/pair`, `settings`. Validasi dengan zod yang dibagi lewat `packages/shared`. Webhook channel di `/hooks/telegram` dan `/hooks/whatsapp` (diverifikasi secret/signature).

## 10. Non-fungsional

- Rate limit pada login dan webhook. Semua secret lewat env, jangan di repo.
- Log terstruktur (pino). Endpoint `/healthz`.
- Backup `mysqldump` harian via cron, simpan 14 hari, rotasi otomatis.
- Test: unit test parser dan logika reminder, integrasi API dengan DB test (Testcontainers atau compose). Minimal CI GitHub Actions: lint + typecheck + test.
- `.env.example` lengkap, README berisi langkah deploy dari nol.

## 11. Milestone (kerjakan berurutan, commit tiap selesai)

**M1 — Fondasi backend**
Monorepo, Docker Compose (mysql + api), skema + migrasi, auth, CRUD tasks/projects, `task_events`, seed user via CLI.
*Selesai bila:* semua endpoint punya test, `docker compose up` jalan dari nol.

**M2 — Parser + Telegram**
Parser tanggal Indonesia (+unit test), `ChannelAdapter`, bot Telegram (long polling), pairing, input teks bebas, semua perintah di 5.2, inline keyboard.
*Selesai bila:* kirim "besok jam 3 sore kirim laporan #kerja !tinggi" membuat task yang benar, dan `/done` bekerja.

**M3 — Reminder**
Tabel reminders, worker dengan klaim atomik, digest harian, overdue nudge, quiet hours, aksi dari pesan reminder.
*Selesai bila:* simulasi restart di tengah antrean tidak membuat reminder ganda maupun hilang (ada test).

**M4 — Dashboard**
React + Tailwind sesuai bagian 8: dashboard, tasks, projects, settings, login.
*Selesai bila:* semua aksi di web tercermin di chat dan sebaliknya.

**M5 — PWA & deploy**
Manifest, service worker, nginx + HTTPS, backup script, README deploy.
*Selesai bila:* aplikasi terpasang di HP dan bisa dibuka offline (read-only).

**M6 — WhatsApp**
Adapter sesuai keputusan di bagian 6, perintah teks, pairing, reminder lewat WhatsApp.
*Selesai bila:* alur input dan reminder yang sama dengan Telegram berjalan.

**Fase 2 (opsional):** task berulang, calendar view, web push, parser LLM fallback, voice note → task, lampiran.

## 12. Hal yang harus ditanyakan agent kepada pemilik sebelum M6

1. Pakai WhatsApp resmi (berbayar untuk reminder di luar 24 jam) atau library tidak resmi (gratis tapi berisiko)?
2. Domain dan sertifikat HTTPS untuk PWA sudah ada?
3. Project baru yang disebut lewat `#nama` dibuat otomatis atau harus dikonfirmasi?