# CLAUDE.md

Spesifikasi lengkap: `TASK_TRACKER_SPEC.md`. Kerjakan milestone berurutan; setelah tiap milestone jalankan lint + typecheck + test, commit, lalu berhenti dan laporkan.

## Status milestone
- [x] M1 — Fondasi backend
- [x] M2 — Parser + Telegram (bot: azraelbot, maskot burung hantu "Azrael")
- [x] M3 — Reminder
- [x] M4 — Dashboard
- [ ] M5 — PWA & deploy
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
- LLM (Groq) hanya fallback dan selalu minta konfirmasi (ADR 0002).
- Reminder: `ReminderPlanner` (listener TasksService) menulis baris `reminders`; `ReminderWorker` polling DB, klaim atomik, stale claim dilepas setelah 2 menit. Jangan pakai timer di memori untuk jadwal.
- Web: data server lewat hook di `apps/web/src/lib/queries.ts` (TanStack Query, refetch 20 dtk); warna lewat token semantik di `styles.css` (`bg-surface`, `text-muted`, …), jangan hex mentah di komponen. Quick-add web memanggil `POST /tasks/quick` (parser yang sama dengan bot).
- Maskot: edit `scripts/build-mascot.mjs`, lalu `npm run mascot`. Jangan edit PNG/SVG hasil generate.

## Catatan lingkungan dev (Windows)
Import modul dingin bisa lambat (antivirus memindai node_modules); server bisa butuh 20–40 detik untuk start pertama.
