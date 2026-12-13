# VeriC-.check

Prototipe QC dan kepatuhan SOP berbasis angka, boolean, dan teks. Tidak ada unggahan foto atau pemrosesan vision. Supervisor memutuskan kasus borderline lewat graph LangGraph yang ditahan oleh `interrupt()` lalu dilanjutkan dengan `Command(resume=...)`.

## Menjalankan lokal

Butuh Python 3.11+, Node.js 20+, dan npm.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload
```

API tersedia di `http://localhost:8000`; dokumentasi interaktif di `/docs`. Saat startup, seed membuat produk `ELC-PSU-12V` dan dua batch historis secara idempotent. `.env` diabaikan Git. Kosongkan `GOOGLE_API_KEY` untuk mode deterministik; analisis catatan oleh Gemini hanya aktif saat kunci tersedia.

Jalankan frontend di terminal kedua:

```powershell
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. UI mengirim role `staff` atau `supervisor` lewat `X-Role`; tidak ada login.

UI menyimpan sesi Staf aktif di browser dan memperbarui keputusan serta antrean setiap 1.8 detik. Supervisor mendapat toast setelah keputusan dikirim; halaman Staf menampilkan toast saat status berubah.

## Alur demo

Mulai sesi melalui UI atau `POST /api/inspections/start` dengan `X-Role: staff`. Batch baru butuh `total_batch_units`. Nilai SOP seed:

| Langkah | Input | PASS | BORDERLINE | FAIL |
| --- | --- | --- | --- | --- |
| Tegangan keluaran | Angka volt | 11.4–12.6 | Sampai 0.2 V di luar batas | Lebih jauh dari margin |
| Ripple keluaran | Angka mV | 0–120 | Sampai 20 mV di luar batas | Lebih jauh dari margin |
| Indikator daya | Boolean | `true` | — | `false` |
| Kondisi fisik | Teks terstruktur | `layak`, `normal`, `tidak ada cacat` | Catatan anomali dapat menaikkan PASS jika Gemini aktif | Nilai teks lain |

Kirim langkah berurutan. Input `BORDERLINE` atau `FAIL` mengubah sesi ke `PENDING_APPROVAL`, mengunci label, dan menahan graph sampai Supervisor memilih `APPROVED_PASS`, `SEND_TO_REWORK`, atau `REJECTED_SCRAP`. Persetujuan berlaku untuk langkah itu saja. Setelah `SEND_TO_REWORK`, Staf menekan **Mulai pengerjaan ulang** untuk mengulang SOP dari langkah pertama; riwayat tetap tersimpan. Sesi `PASSED` membuka label `QC PASSED` dan mengubah WMS menjadi `READY_TO_SHIP`; sesi rework yang belum lolos/tolak tetap `QUARANTINE`.

Webhook memakai `VERICHECK_WEBHOOK_URL`. Payload terkirim satu kali setelah rasio batch melewati 5%. Kegagalan tercatat; Supervisor dapat mencoba ulang lewat `POST /api/supervisor/webhook-retry/{batch_number}`.

Data transaksi tersimpan di `veric_check.db`; checkpoint graph di `veric_check_checkpoints.db`. Dua file menghindari SQLite writer lock antara transaksi SQLModel dan saver async. Nama project backend di `pyproject.toml` adalah `veric_check`; kode aplikasi tetap di modul `app` agar perintah `uvicorn app.main:app` dan guardrail `app/agent/` terpenuhi.

## Uji

```powershell
python -m pytest -q
cd frontend
npm run lint
npm run build
```

Uji backend mencakup batas toleransi, guardrail urutan, serial duplikat, jalur PASS, HITL resume Supervisor, pemisahan role, dan payload alert rasio cacat di atas 5%.
