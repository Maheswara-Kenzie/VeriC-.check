# Product Requirements Document (PRD) — VeriC-.check

## 1. Ringkasan Produk
* **Nama Produk:** VeriC-.check
* **Kategori Kompetisi:** Software Development — Tech League 2026 (GDGoC IPB University)
* **Tema:** *Agentic Era: Human-AI Collaboration in the Digital Economy*
* **Deskripsi Singkat:** VeriC-.check adalah sistem agen AI otonom yang mengawal proses *Quality Control* (QC) dan kepatuhan *Standard Operating Procedure* (SOP) di lini produksi maupun gudang berbasis inspeksi data terstruktur (angka pengujian, parameter fungsional, dan catatan fisik — **non-vision**). Sistem ini memastikan setiap tahapan SOP dijalankan secara berurutan, mencegah produk cacat (*defect*) lolos ke konsumen, serta melibatkan Supervisor QC melalui gerbang persetujuan (*Human-in-the-Loop*) untuk kasus anomali atau ambang batas (*borderline*).

## 2. Latar Belakang Masalah
Di sektor manufaktur menengah dan gudang distribusi Indonesia, proses QC sering mengalami kegagalan akibat:
1. **Tahapan SOP Terlewat:** Saat volume produksi meningkat, staf QC terburu-buru sehingga melewatkan langkah pengujian wajib.
2. **Keputusan Abu-Abu (*Borderline*):** Hasil pengukuran yang berada tepat di pinggir batas toleransi atau temuan anomali non-numerik (seperti suara dengung atau bau hangus) sering diloloskan sepihak tanpa eskalasi.
3. **Proses Manual Terputus:** Pencatatan hasil uji, pencetakan label lolos QC, pembaruan stok gudang (WMS), dan pelaporan lonjakan cacat ke manajer masih terpisah secara manual.

## 3. Target Pengguna (*User Personas*)
1. **Staf QC (*Inspector* — `role: staff`):** Memulai sesi inspeksi produk berdasarkan SKU atau nomor serial, menjalankan langkah pengujian sesuai panduan agen AI, menginput data ukur atau status fungsional, dan mencetak label `QC PASSED` jika sesi telah tervalidasi.
2. **Supervisor QC (`role: supervisor`):** Memantau antrean kasus eskalasi (*borderline*/anomali), meninjau log pengujian beserta analisis agen, serta memberikan keputusan akhir (`APPROVED_PASS`, `SEND_TO_REWORK`, atau `REJECTED_SCRAP`).

## 4. Cakupan Fitur Utama (*Functional Requirements*)
| ID | Fitur | Deskripsi & Kriteria Penerimaan (*Acceptance Criteria*) |
| :--- | :--- | :--- |
| **FR-01** | **Dekomposisi SOP Otomatis** | Saat Staf QC memasukkan `sku_code`, agen menarik aturan SOP dari database dan memecahnya menjadi urutan langkah inspeksi wajib beserta batas toleransinya. |
| **FR-02** | **Sequential Step Guardrail** | Sistem wajib menolak input untuk langkah ke-$N$ jika langkah ke-$(N-1)$ belum berstatus `PASS` atau belum disetujui Supervisor. |
| **FR-03** | **Evaluasi Toleransi & Anomali** | Agen mengevaluasi input angka terhadap batas toleransi deterministik (`PASS`, `BORDERLINE`, `FAIL`) serta membaca catatan teks inspektur untuk mendeteksi indikasi cacat tersembunyi. |
| **FR-04** | **Human-in-the-Loop (HITL) Gate** | Jika suatu langkah berstatus `BORDERLINE`, agen membekukan sesi (`PENDING_APPROVAL`), mengunci cetak label, dan mengirim tiket eskalasi ke dashboard Supervisor. |
| **FR-05** | **Eksekusi Aksi Pasca-Validasi** | Setelah seluruh langkah SOP valid (atau disetujui Supervisor), agen otomatis membuka kunci dan membuat payload label `QC PASSED` serta mengubah status stok WMS menjadi `READY_TO_SHIP`. |
| **FR-06** | **Deteksi Lonjakan Cacat Batch** | Setiap kali ada unit berstatus `REJECTED` atau `REWORK`, agen menghitung rasio cacat pada `batch_number` terkait. Jika $>5\%$, agen otomatis mengirim notifikasi *webhook* peringatan. |

## 5. Batasan Ruang Lingkup (*Out of Scope* MVP)
* **Tanpa Computer Vision / AI Vision:** Sistem tidak menerima unggahan foto/video maupun pemrosesan kamera; seluruh validasi berbasis teks, angka, dan status boolean.
* **Autentikasi Sederhana:** Pemisahan hak akses MVP menggunakan header HTTP `X-Role` (`staff` / `supervisor`) tanpa alur registrasi atau OAuth kompleks.