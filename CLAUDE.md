# CLAUDE.md

Spesifikasi lengkap: `TASK_TRACKER_SPEC.md`. Kerjakan milestone berurutan; setelah tiap milestone jalankan lint + typecheck + test, commit, lalu berhenti dan laporkan.

## Status milestone
- [x] M1 — Fondasi backend
- [ ] M2 — Parser + Telegram
- [ ] M3 — Reminder
- [ ] M4 — Dashboard
- [ ] M5 — PWA & deploy
- [ ] M6 — WhatsApp

## Perintah
- `npm run lint` / `npm run typecheck` / `npm test` (butuh MySQL; DB `TEST_DATABASE_URL` di-drop & dibuat ulang tiap run)
- `npm run db:generate` setelah mengubah `apps/api/src/db/schema.ts`, lalu commit file di `apps/api/drizzle/`
- `npm run dev:api`, `npm run user:create -- --email ... --name ...`

## Aturan arsitektur (lihat docs/adr)
- Semua perubahan task lewat `TasksService`; setiap perubahan menulis `task_events` di transaksi yang sama.
- Waktu disimpan UTC (`DATETIME(3)`); konversi zona waktu hanya di tepi (tampilan, parser).
- Skema zod dibagi lewat `packages/shared` (dipakai API dan web).
- Pesan error untuk pengguna dalam Bahasa Indonesia.

## Catatan lingkungan dev (Windows)
Import modul dingin bisa lambat (antivirus memindai node_modules); server bisa butuh 20–40 detik untuk start pertama.
