# AGENTS.md — Engineering Rules & Architectural Guardrails for VeriC-.check

## 1. Project Identity & Core Domain
- **Project Name:** VeriC-.check
- **Purpose:** Autonomous Quality Control (QC) & SOP Compliance Agentic System for manufacturing/warehouse inspection.
- **Tech Stack:**
  - **Backend:** Python 3.11+, FastAPI, Uvicorn, SQLModel/SQLAlchemy (SQLite), LangGraph (`langgraph-checkpoint-sqlite`), `langchain-google-genai` (`gemini-2.5-flash`), `httpx`.
  - **Frontend (when built):** React + TypeScript + Vite + Tailwind CSS (Dark Mode, clean slate/emerald/amber palette, no excessive gradients).

## 2. Strict Architectural Constraints (DO NOT VIOLATE)
1. **NO Computer Vision / AI Vision:** NEVER add image upload endpoints, camera capture modules, OpenCV, YOLO, Pillow image analysis, or multimodal image inputs. All QC inspections MUST remain strictly text, boolean, and numeric parameter-based.
2. **Deterministic Math & Guardrails:**
   - NEVER delegate numeric tolerance checks (`min`, `max`, `borderline_margin`) or batch defect rate percentages (`> 5%`) to LLM arithmetic. Always compute them via deterministic Python functions in `app/agent/tools.py`.
   - Enforce strict sequential SOP execution: reject any step submission where `step_number != session.current_step`.
   - Keep `label_unlocked = False` until all SOP steps are `PASS` or explicitly approved via the Supervisor HITL gate.
3. **True Agentic Architecture (LangGraph):**
   - Use LangGraph state machine with `SqliteSaver` checkpointing.
   - Implement the Human-in-the-Loop (HITL) approval gate using LangGraph's native `interrupt()` mechanism and resume via `Command(resume=...)`. Do NOT replace HITL with simple CRUD status flags without graph suspension.
4. **Language Requirement:** All LLM system prompts, `ai_reasoning` outputs, SOP validation error messages, HITL escalation summaries, and webhook alert texts MUST be written in **Bahasa Indonesia**.
5. **Role Authorization:** Enforce role separation (`staff` vs `supervisor`) via the `X-Role` HTTP header dependency on protected routes.

## 3. Coding Standards & Agent Behavior
- **Ask Before Guessing:** If a requirement, schema field, or API contract is ambiguous, ask concise clarifying questions BEFORE writing or modifying code. Do not make unilateral architectural changes.
- **Complete Implementation:** Never leave `# TODO`, `pass`, or mock placeholder logic in core agent nodes, tools, or database models.
- **Code Style:** Use Python type hints everywhere, Pydantic v2 schemas for request/response validation, and keep business logic inside `app/agent/` rather than inside FastAPI route handlers.
- **Database Seeding:** Ensure `app/seed.py` runs idempotently on FastAPI startup to populate the default product (`ELC-PSU-12V`) and historical batch records if the database is empty.

## 4. Verification Checklist Before Completing Tasks
- Verify `uvicorn app.main:app --reload` boots cleanly without import or schema errors.
- Confirm SQLite database (`veric_check.db`) and LangGraph checkpoint tables initialize properly.
- Test both paths: (1) normal sequential `PASS` unlocking the thermal label and updating WMS status to `READY_TO_SHIP`, and (2) `BORDERLINE` input triggering `PENDING_APPROVAL` and resuming cleanly after Supervisor decision.

## 5. Keputusan proyek
- Batch memakai tabel `batches` dengan `total_batch_units`, `defect_count`, dan status webhook; seed historis berjalan saat tabel batch kosong.
- Draft SOP demo `ELC-PSU-12V` disusun untuk prototipe: tegangan keluaran 11.4–12.6 V (margin borderline 0.2 V); ripple 0–120 mV (margin 20 mV); indikator daya boolean harus `true`; kondisi fisik teks harus `layak`, `normal`, atau `tidak ada cacat`.
- `FAIL` otomatis menjadi `REWORK`. `APPROVED_PASS` hanya menyetujui langkah borderline; `SEND_TO_REWORK` menjadi `REWORK`; `REJECTED_SCRAP` menjadi `REJECTED`. Ketiga status gagal tetap `QUARANTINE` dan label terkunci.
- LLM hanya boleh menaikkan `PASS` menjadi `BORDERLINE` dari catatan. LLM tidak tersedia atau gagal berarti mode deterministik tetap berjalan dengan alasan Bahasa Indonesia.
- Webhook memakai URL `VERICHECK_WEBHOOK_URL`; satu pengiriman sukses per batch saat rasio cacat `> 5%`; kegagalan dicatat dan dapat dicoba ulang Supervisor melalui endpoint retry. Payload berisi nomor batch, jumlah cacat, total unit, dan rasio.
- Graph memakai `AsyncSqliteSaver`; data inspeksi disimpan di `veric_check.db`, checkpoint di `veric_check_checkpoints.db`. Pemisahan ini mencegah SQLite writer lock yang teruji ketika SQLModel dan checkpointer async menulis file yang sama.
- Serial duplikat ditolak dengan HTTP 409 dan respons membawa detail sesi lama untuk ditampilkan. Frontend menyediakan dashboard Staf dan Supervisor, reasoning trace, modal keputusan, pemilih peran via `X-Role`, dan label `QC PASSED`.
- Tooling: `pytest`, `requirements.txt`, seed, README, dan ESLint frontend (ditambahkan setelah benturan lint checklist diputuskan); tanpa skrip demo terpisah. Nama database `veric_check.db`, project backend `veric_check`, paket frontend `veric_check_web`, folder proyek tetap `VeriC-.check`.
- Konflik dokumen: aturan seed historis di AGENTS.md dan FR-06 PRD.md membutuhkan data batch, tetapi skema TRD.md awal tidak memuat `batches`; tabel ditambahkan. AGENTS.md/TRD.md awal menyebut `SqliteSaver` dan satu DB; pilihan async serta file checkpoint terpisah diterapkan setelah uji membuktikan lock SQLite dengan satu file.
