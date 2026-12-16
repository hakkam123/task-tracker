# ADR 0002 — Parser aturan dulu, LLM (Groq) hanya sebagai cadangan

- Status: Accepted
- Tanggal: 2026-12-16

## Konteks
Pesan chat diubah jadi task (judul, tenggat, project, prioritas). Spec meminta parser berbasis aturan + test, LLM opsional di balik feature flag, dan "kalau ambigu, bertanya balik, jangan menebak diam-diam". Pemilik memilih Groq (tier gratis) dan menyatakan isi task tidak sensitif.

## Opsi
1. Hanya parser aturan. Gratis, deterministik; ekspresi di luar aturan ("sebelum maghrib", "akhir pekan") jadi teks judul.
2. LLM untuk semua pesan. Fleksibel, tapi tiap pesan bergantung jaringan/kuota, lebih lambat, dan bisa salah dengan yakin.
3. **Aturan dulu, LLM hanya bila aturan gagal atau menyisakan kata waktu yang tidak dikenal.**

## Keputusan
Opsi 3, `LLM_FALLBACK=on|off` (default off), provider Groq lewat endpoint OpenAI-compatible, model di `GROQ_MODEL`.
- Output LLM divalidasi zod; tanggal lampau dibuang.
- Hasil LLM **tidak pernah disimpan langsung**: bot menampilkan tafsirannya dengan tombol Simpan/Batal (WhatsApp: balas "ya").
- Bila LLM gagal/timeout (10 dtk), bot kembali ke hasil aturan, atau bertanya balik bila input ambigu.

## Konsekuensi
- Pesan biasa tetap instan dan gratis; LLM hanya dipanggil untuk sebagian kecil pesan.
- Teks pesan yang memicu fallback dikirim ke Groq.
- Konfirmasi yang menunggu disimpan di memori 15 menit; hilang bila server restart (pengguna cukup kirim ulang).

## Tinjau ulang bila
- Model default di Groq dihentikan (ganti `GROQ_MODEL`), atau
- Tier gratis Groq berubah, atau fallback dipakai untuk lebih dari ~20% pesan (perluas aturan parser).
