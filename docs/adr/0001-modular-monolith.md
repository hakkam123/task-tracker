# ADR 0001 — Modular monolith, satu proses Node

- Status: Accepted
- Tanggal: 2026-12-16

## Konteks
Proyek pribadi, satu pengguna, satu server kecil. Ada empat jenis kerja: REST API untuk PWA, bot Telegram (long polling), bot WhatsApp (M6), dan scheduler reminder. Prioritas: murah, ringan, gampang dirawat.

## Opsi
1. **Modular monolith** (satu proses Fastify; modul `auth`, `tasks`, `projects`, `settings`, `dashboard`, nanti `channels`, `parser`, `reminders`). Biaya: satu proses jatuh = semua jatuh; diatasi `restart: unless-stopped` dan scheduler berbasis DB.
2. **Pisah proses** (api, bot-worker, scheduler-worker). Biaya: tiga container, koordinasi deploy, tanpa manfaat skala pada beban satu orang.

## Keputusan
Opsi 1. Aturan batas modul:
- Semua perubahan task lewat `TasksService` (web maupun chat). Service menulis `task_events` dalam transaksi yang sama, jadi riwayat tidak mungkin bolong.
- Adapter channel (Telegram/WhatsApp) hanya bicara dengan service, tidak menyentuh tabel langsung.
- Reminder (M3) bereaksi lewat `TaskChangeListener`, bukan dipanggil dari route.
- Scheduler berbasis polling DB + klaim atomik, jadi aman bila suatu saat dijalankan di proses terpisah.

## Konsekuensi
- Deploy cukup `docker compose up` (api + mysql).
- Memecah worker keluar nanti cukup memindah entrypoint, bukan menulis ulang logika.

## Tinjau ulang bila
- Ada lebih dari satu instance api (perlu kunci leader untuk polling Telegram), atau
- Pengiriman reminder mulai menunda respons API secara terukur.
