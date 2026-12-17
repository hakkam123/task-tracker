# CLAUDE.md

Spesifikasi lengkap: `TASK_TRACKER_SPEC.md`. Kerjakan milestone berurutan; setelah tiap milestone jalankan lint + typecheck + test, commit, lalu berhenti dan laporkan.

## Status milestone
- [x] M1 — Fondasi backend
- [x] M2 — Parser + Telegram (bot: azraelbot, maskot burung hantu "Azrael")
- [x] M3 — Reminder
- [x] M4 — Dashboard
- [x] M5 — PWA & deploy (+ redesign stiker, animasi Azrael, Calendar)
- [ ] M6 — WhatsApp

## Perintah
- `npm run lint` / `npm run typecheck` / `npm test` (butuh MySQL; DB `TEST_DATABASE_URL` di-drop & dibuat ulang tiap run)
- `npm run db:generate` setelah mengubah `apps/api/src/db/schema.ts`, lalu commit file di `apps/api/drizzle/`
- `npm run dev:api` + `npm run dev:web` (Vite proxy `/api` → `API_PROXY_TARGET`, default :3000), `npm run user:create -- --email ... --name ...`, `npm run pair:code -- --email ...`

## Aturan arsitektur (lihat docs/adr)
- Semua perubahan task lewat `TasksService`; setiap perubahan menulis `task_events` di transaksi yang sama.
- Waktu disimpan UTC (`DATETIME(3)`); konversi zona waktu hanya di tepi (tampilan, parser).
- Skema zod dibagi lewat `packages/shared` (dipakai API dan web).
- Pesan error untuk pengguna dalam Bahasa Indonesia.
- Logika chat ada di `ChatService` dan hanya melihat `ChannelAdapter`; adapter tidak menyentuh DB.
- Parser tanggal di `packages/shared/src/parser.ts` (dipakai bot dan quick-add web). Tambah kasus test untuk setiap aturan baru.
- Parser: typo 1 huruf di nama bulan panjang dikoreksi ("dsember"); tanpa `#`, nama project yang sudah ada di akhir pesan dipakai sebagai project (`knownProjects`).
- LLM (Groq) hanya fallback dan selalu minta konfirmasi (ADR 0002). Dipanggil bila parser ragu, atau judul ≥ 9 kata (untuk diringkas; tanggal/project hasil parser tetap dipakai, pesan asli disimpan di `notes`).
- Reminder: `ReminderPlanner` (listener TasksService) menulis baris `reminders`; `ReminderWorker` polling DB, klaim atomik, stale claim dilepas setelah 2 menit. Jangan pakai timer di memori untuk jadwal.
- Web: data server lewat hook di `apps/web/src/lib/queries.ts` (TanStack Query, refetch 20 dtk); warna lewat token semantik di `styles.css` (`bg-surface`, `text-muted`, …), jangan hex mentah di komponen. Quick-add web memanggil `POST /tasks/quick` (parser yang sama dengan bot).
- Desain "stiker": kartu `sticker`/`sticker-sm` (border ink 2px + bayangan offset), tombol `press`, highlight judul `marker`, font Bricolage Grotesque. Aksen `sun/tomato/mint/sky/grape/pink/owl`; teks di atas aksen selalu `text-on-accent` (ink). Warna project = data (boleh inline style).
- Maskot: satu rig di `scripts/build-mascot.mjs` (bagian bernama `az-*`, mood `m-<mood>`), lalu `npm run mascot` → `assets/mascot/rig.svg` (web, dianimasikan `apps/web/src/mascot.css`), pose SVG/PNG, GIF Telegram `apps/api/assets/mascot/*.gif` (dikirim sendAnimation, file_id di-cache), favicon & ikon PWA. Jangan edit hasil generate. Komponen `<Azrael mood>`; reaksi sesaat lewat `mascot.react(mood, ms)` (`lib/mascot.ts`).
- Menu dropdown (`Menu` di ui.tsx) di-portal ke body dengan posisi fixed, jadi tidak terpotong `overflow-hidden`.
- PWA: konfigurasi di `apps/web/vite.config.ts` (Workbox). `GET /api/v1/*` NetworkFirst ke cache `tt-api` (dihapus saat logout); offline = read-only (`lib/api.ts` menolak non-GET).
- Deploy: `docker/compose.yml` (mysql, api, web=nginx, certbot). Template nginx `docker/nginx/default.conf.template` (hanya `${DOMAIN}` yang disubstitusi). Skrip: `docker/scripts/{preflight,init-letsencrypt,deploy,backup,restore}.sh`. Job CI `docker` menguji stack ini (self-signed `localhost`); `.gitattributes` memaksa LF untuk file yang jalan di Linux.

## Catatan lingkungan dev (Windows)
Import modul dingin bisa lambat (antivirus memindai node_modules); server bisa butuh 20–40 detik untuk start pertama.
