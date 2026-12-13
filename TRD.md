# Technical Requirements Document (TRD) — VeriC-.check

## 1. Arsitektur Sistem & Tech Stack
* **Backend Framework:** Python 3.11+, FastAPI, Uvicorn, Pydantic v2.
* **Agent Orchestration:** LangGraph (`langgraph`, `langgraph-checkpoint-sqlite`) untuk manajemen *state machine*, *conditional routing*, dan interupsi HITL (`interrupt()` / `Command(resume=...)`).
* **LLM Engine:** Google Gemini (`gemini-2.5-flash` via `langchain-google-genai`) untuk *reasoning* kontekstual, analisis catatan inspektur, dan pemanggilan *tools*.
* **Database & Checkpointer:** SQLite (`veric_check.db`) menggunakan SQLModel / SQLAlchemy untuk data transaksional serta `AsyncSqliteSaver` di `veric_check_checkpoints.db` untuk menyimpan *state* agen yang tertunda di *Approval Gate*.
* **Integrasi Eksternal:** `httpx` (AsyncClient) untuk pengiriman payload JSON ke endpoint *webhook* peringatan (Discord/Slack/mock receiver).
* **Frontend (Tahap Lanjutan):** React + TypeScript + Vite + Tailwind CSS (UI *dark mode* bersih dengan panel *live reasoning trace* dan modal persetujuan).

## 2. Arsitektur Graph Agen (LangGraph State Machine)
* **State (`AgentState`):** Menyimpan `session_id`, `thread_id`, `sku_code`, `batch_number`, `serial_number`, `sop_steps`, `current_step`, `latest_input`, `latest_notes`, `step_verdict`, `ai_reasoning`, `supervisor_decision`, dan `actions_triggered`.
* **Nodes:**
  1. `decompose_sop`: Mengambil definisi SOP produk dari tabel `products_sop`.
  2. `evaluate_step`: Menjalankan *tool* deterministik `validate_sop_parameter` + *reasoning* LLM untuk menghasilkan `step_verdict` dan `ai_reasoning`.
  3. `human_approval_gate`: Memanggil `interrupt()` jika `step_verdict == "BORDERLINE"`, menyimpan tiket ke `human_approvals`, dan menunggu payload keputusan Supervisor.
  4. `execute_pass_actions`: Memanggil *tools* `unlock_and_generate_qc_label` dan `update_wms_inventory`.
  5. `finalize_failure`: Memperbarui status sesi ke `REJECTED`/`REWORK` dan memanggil *tool* `check_batch_defect_rate_and_alert`.

## 3. Skema Database Relasional (SQLite)
1. **`products_sop`**: `id` (PK), `sku_code` (Unique), `product_name`, `sop_version`, `sop_steps` (JSON).
2. **`inspection_sessions`**: `id` (PK), `thread_id` (Unique), `batch_number`, `serial_number` (Unique), `sku_code` (FK), `current_step`, `status` (`IN_PROGRESS` | `PENDING_APPROVAL` | `PASSED` | `REWORK` | `REJECTED`), `label_unlocked` (Bool), `label_payload` (JSON), `wms_status` (`QUARANTINE` | `READY_TO_SHIP`), `created_at`, `updated_at`.
3. **`inspection_step_logs`**: `id` (PK), `session_id` (FK), `step_number`, `step_title`, `input_value`, `inspector_notes`, `verdict` (`PASS` | `BORDERLINE` | `FAIL`), `ai_reasoning`, `created_at`.
4. **`human_approvals`**: `id` (PK), `session_id` (FK), `escalation_reason`, `decision` (`APPROVED_PASS` | `SEND_TO_REWORK` | `REJECTED_SCRAP`), `supervisor_notes`, `decided_at`.
5. **`agent_action_logs`**: `id` (PK), `session_id` (FK), `tool_name`, `payload` (JSON), `status`, `executed_at`.
6. **`batches`**: `batch_number` (PK), `total_batch_units`, `defect_count`, `webhook_status`, `webhook_payload` (JSON), `created_at`.

## 4. Spesifikasi Kontrak API (*Endpoints*)
* `GET /api/products` — Daftar produk & rincian tahapan SOP.
* `POST /api/inspections/start` (`X-Role: staff`) — Memulai sesi baru dan mengembalikan langkah SOP ke-1.
* `POST /api/inspections/{session_id}/step` (`X-Role: staff`) — Mengirim hasil pengujian langkah aktif dan mengeksekusi evaluasi agen.
* `GET /api/inspections/{session_id}` — Detail lengkap sesi, riwayat *reasoning*, status kunci label, dan log *tool calling*.
* `GET /api/supervisor/pending` (`X-Role: supervisor`) — Daftar seluruh sesi yang tertahan di gerbang HITL.
* `POST /api/supervisor/decide/{session_id}` (`X-Role: supervisor`) — Mengirim keputusan Supervisor dan melanjutkan eksekusi graph LangGraph.
* `POST /api/mock/webhook-receiver` & `GET /api/mock/wms-status` — Penerima *webhook* internal dan pemantau status stok WMS.
* `POST /api/supervisor/webhook-retry/{batch_number}` (`X-Role: supervisor`) — Mencoba ulang alert batch yang gagal dikirim.

## 5. Persyaratan Non-Fungsional (*Non-Functional Requirements*)
* **Determinisme Logika:** Perhitungan batas toleransi numerik (`tolerance_min`, `tolerance_max`, `borderline_margin`) dan perhitungan rasio *defect* (`defect_count / total_batch_units > 0.05`) wajib dieksekusi oleh fungsi Python murni, bukan tebakan aritmatika LLM.
* **Auditabilitas:** Setiap eksekusi aksi agen ke sistem eksternal/database wajib tercatat di `agent_action_logs` beserta *timestamp* dan *payload*-nya.
