"""FastAPI entry point for VeriC-.check."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import logging
from typing import Annotated, Any
from uuid import uuid4

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from sqlalchemy import func
from sqlmodel import Session, select
from sqlalchemy.exc import IntegrityError

from app.agent.graph import build_graph, reopen_rework, resume_inspection, run_inspection, _send_batch_alert
from app.config import CHECKPOINT_DATABASE_PATH, CORS_ORIGINS, DATABASE_PATH
from app.database import engine, get_session, initialize_database
from app.models import AgentActionLog, Batch, HumanApproval, InspectionSession, InspectionStepLog, ProductSOP
from app.schemas import InspectionStart, ProductRead, StepSubmission, SupervisorDecision
from app.seed import requeue_unreviewed_failures, seed_data

logger = logging.getLogger("veric_check")

@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    CHECKPOINT_DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    initialize_database()
    seed_data()
    legacy_failures = requeue_unreviewed_failures()
    async with AsyncSqliteSaver.from_conn_string(str(CHECKPOINT_DATABASE_PATH)) as checkpointer:
        await checkpointer.conn.execute("PRAGMA journal_mode=WAL")
        await checkpointer.conn.execute("PRAGMA busy_timeout=30000")
        await checkpointer.setup()
        application.state.graph = build_graph(checkpointer)
        application.state.webhook_events = []
        for state in legacy_failures:
            await run_inspection(application.state.graph, state)
        yield


app = FastAPI(title="VeriC-.check API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(dict.fromkeys([*CORS_ORIGINS, "http://localhost:5173", "http://127.0.0.1:5173"])),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def require_role(expected: str) -> Callable[..., str]:
    def check_role(x_role: Annotated[str | None, Header()] = None) -> str:
        if x_role != expected:
            raise HTTPException(status_code=403, detail=f"Header X-Role harus bernilai '{expected}'.")
        return x_role
    return check_role


StaffRole = Annotated[str, Depends(require_role("staff"))]
SupervisorRole = Annotated[str, Depends(require_role("supervisor"))]
DbSession = Annotated[Session, Depends(get_session)]


def _step_read(db: Session, session_id: int) -> list[dict[str, Any]]:
    logs = db.exec(select(InspectionStepLog).where(InspectionStepLog.session_id == session_id).order_by(InspectionStepLog.step_number, InspectionStepLog.id)).all()
    return [{"step_number": log.step_number, "title": log.step_title, "input_value": log.input_value,
             "inspector_notes": log.inspector_notes, "verdict": log.verdict, "ai_reasoning": log.ai_reasoning,
             "created_at": log.created_at.isoformat()} for log in logs]


def _approval_read(db: Session, session_id: int) -> list[dict[str, Any]]:
    approvals = db.exec(select(HumanApproval).where(HumanApproval.session_id == session_id).order_by(HumanApproval.id)).all()
    return [{"id": item.id, "step_number": item.step_number, "escalation_reason": item.escalation_reason,
             "decision": item.decision, "supervisor_notes": item.supervisor_notes,
             "created_at": item.created_at.isoformat(),
             "decided_at": item.decided_at.isoformat() if item.decided_at else None} for item in approvals]


def _session_detail(db: Session, inspection: InspectionSession) -> dict[str, Any]:
    actions = db.exec(select(AgentActionLog).where(AgentActionLog.session_id == inspection.id).order_by(AgentActionLog.id)).all()
    return {
        "id": inspection.id, "thread_id": inspection.thread_id, "batch_number": inspection.batch_number,
        "serial_number": inspection.serial_number, "sku_code": inspection.sku_code,
        "current_step": inspection.current_step, "status": inspection.status,
        "label_unlocked": inspection.label_unlocked, "label_payload": inspection.label_payload,
        "wms_status": inspection.wms_status, "created_at": inspection.created_at.isoformat(),
        "updated_at": inspection.updated_at.isoformat(), "step_logs": _step_read(db, inspection.id),
        "approvals": _approval_read(db, inspection.id),
        "actions": [{"tool_name": item.tool_name, "payload": item.payload, "status": item.status,
                     "executed_at": item.executed_at.isoformat()} for item in actions],
    }


@app.get("/api/products", response_model=list[ProductRead])
def list_products(db: DbSession) -> list[ProductRead]:
    return db.exec(select(ProductSOP).order_by(ProductSOP.sku_code)).all()


@app.post("/api/inspections/start", status_code=status.HTTP_201_CREATED)
def start_inspection(body: InspectionStart, request: Request, db: DbSession, _role: StaffRole) -> dict[str, Any]:
    product = db.exec(select(ProductSOP).where(ProductSOP.sku_code == body.sku_code)).first()
    if product is None:
        raise HTTPException(status_code=404, detail="SKU tidak memiliki SOP terdaftar.")
    existing = db.exec(select(InspectionSession).where(InspectionSession.serial_number == body.serial_number)).first()
    if existing:
        raise HTTPException(status_code=409, detail={"message": "Nomor serial sudah pernah diinspeksi; sesi sebelumnya ditampilkan.", "existing_session": _session_detail(db, existing)})
    batch = db.get(Batch, body.batch_number)
    if batch is None:
        if body.total_batch_units is None:
            raise HTTPException(status_code=422, detail="total_batch_units wajib untuk batch baru.")
        batch = Batch(batch_number=body.batch_number, total_batch_units=body.total_batch_units)
        db.add(batch)
        db.commit()
    elif body.total_batch_units is not None and batch.total_batch_units != body.total_batch_units:
        raise HTTPException(status_code=409, detail="total_batch_units tidak cocok dengan batch yang sudah tercatat.")
    inspected_units = db.exec(select(func.count(InspectionSession.id)).where(InspectionSession.batch_number == body.batch_number)).one()
    if inspected_units >= batch.total_batch_units:
        raise HTTPException(status_code=409, detail="Seluruh unit pada batch ini sudah memiliki sesi inspeksi.")
    inspection = InspectionSession(thread_id=str(uuid4()), batch_number=body.batch_number,
                                   serial_number=body.serial_number, sku_code=body.sku_code)
    db.add(inspection)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Nomor serial atau sesi sudah digunakan.") from exc
    db.refresh(inspection)
    return _session_detail(db, inspection)


@app.post("/api/inspections/{session_id}/step")
async def submit_step(session_id: int, body: StepSubmission, request: Request, db: DbSession, _role: StaffRole) -> dict[str, Any]:
    inspection = db.get(InspectionSession, session_id)
    if inspection is None:
        raise HTTPException(status_code=404, detail="Sesi inspeksi tidak ditemukan.")
    if inspection.status != "IN_PROGRESS":
        raise HTTPException(status_code=409, detail=f"Sesi tidak menerima langkah saat berstatus {inspection.status}.")
    if body.step_number != inspection.current_step:
        raise HTTPException(status_code=409, detail=f"Urutan SOP ketat: hanya langkah {inspection.current_step} yang dapat dikirim.")
    product = db.exec(select(ProductSOP).where(ProductSOP.sku_code == inspection.sku_code)).first()
    if product is None or body.step_number > len(product.sop_steps):
        raise HTTPException(status_code=409, detail="Langkah SOP tidak tersedia.")
    log = InspectionStepLog(session_id=session_id, step_number=body.step_number,
                            step_title=product.sop_steps[body.step_number - 1]["title"],
                            input_value=body.input_value, inspector_notes=body.inspector_notes,
                            verdict="PROCESSING", ai_reasoning="Evaluasi agen sedang berjalan.")
    db.add(log)
    db.commit()
    initial_state = {
        "session_id": inspection.id, "thread_id": inspection.thread_id, "sku_code": inspection.sku_code,
        "batch_number": inspection.batch_number, "serial_number": inspection.serial_number,
        "current_step": inspection.current_step, "latest_input": body.input_value,
        "latest_notes": body.inspector_notes, "actions_triggered": [],
    }
    try:
        await run_inspection(request.app.state.graph, initial_state)
    except Exception as exc:
        logger.exception("Eksekusi graph gagal untuk sesi %s", session_id)
        raise HTTPException(status_code=500, detail=f"Eksekusi agen gagal: {type(exc).__name__}.") from exc
    db.expire_all()
    inspection = db.get(InspectionSession, session_id)
    return _session_detail(db, inspection)


@app.get("/api/inspections/{session_id}")
def get_inspection(session_id: int, db: DbSession) -> dict[str, Any]:
    inspection = db.get(InspectionSession, session_id)
    if inspection is None:
        raise HTTPException(status_code=404, detail="Sesi inspeksi tidak ditemukan.")
    return _session_detail(db, inspection)


@app.post("/api/inspections/{session_id}/rework")
def restart_rework(session_id: int, db: DbSession, _role: StaffRole) -> dict[str, Any]:
    inspection = db.get(InspectionSession, session_id)
    if inspection is None:
        raise HTTPException(status_code=404, detail="Sesi inspeksi tidak ditemukan.")
    if inspection.status != "REWORK":
        raise HTTPException(status_code=409, detail="Sesi belum berstatus REWORK.")
    reopen_rework(db, inspection)
    db.refresh(inspection)
    return _session_detail(db, inspection)


@app.get("/api/supervisor/pending")
def pending_approvals(db: DbSession, _role: SupervisorRole) -> list[dict[str, Any]]:
    inspections = db.exec(select(InspectionSession).where(InspectionSession.status == "PENDING_APPROVAL").order_by(InspectionSession.created_at)).all()
    return [_session_detail(db, inspection) for inspection in inspections]


@app.get("/api/analytics")
def analytics(
    db: DbSession,
    _role: SupervisorRole,
    batch_number: str | None = None,
    batch_state: str = Query(default="ALL", pattern="^(ALL|ACTIVE|COMPLETED)$"),
) -> dict[str, Any]:
    batches = db.exec(select(Batch).order_by(Batch.created_at.desc())).all()
    batch_sessions = db.exec(select(InspectionSession).order_by(InspectionSession.created_at.desc())).all()
    sessions_by_batch: dict[str, list[InspectionSession]] = {}
    for session in batch_sessions:
        sessions_by_batch.setdefault(session.batch_number, []).append(session)
    matching_batches = {
        item.batch_number for item in batches
        if batch_state == "ALL"
        or (batch_state == "COMPLETED" and len(sessions_by_batch.get(item.batch_number, [])) >= item.total_batch_units)
        or (batch_state == "ACTIVE" and len(sessions_by_batch.get(item.batch_number, [])) < item.total_batch_units)
    }
    sessions_query = select(InspectionSession)
    if batch_number:
        sessions_query = sessions_query.where(InspectionSession.batch_number == batch_number)
    if batch_state != "ALL":
        sessions_query = sessions_query.where(InspectionSession.batch_number.in_(matching_batches)) if matching_batches else sessions_query.where(InspectionSession.batch_number == "")
    sessions = db.exec(sessions_query.order_by(InspectionSession.created_at.desc())).all()
    session_ids = [item.id for item in sessions if item.id is not None]
    logs = db.exec(select(InspectionStepLog).where(InspectionStepLog.session_id.in_(session_ids))).all() if session_ids else []
    approvals = db.exec(select(HumanApproval).where(HumanApproval.session_id.in_(session_ids))).all() if session_ids else []
    terminal = [item for item in sessions if item.status in {"PASSED", "REWORK", "REJECTED"}]
    rework_ids = {item.session_id for item in approvals if item.decision == "SEND_TO_REWORK"}
    first_pass = sum(item.status == "PASSED" and item.id not in rework_ids for item in terminal)
    pass_after_rework = sum(item.status == "PASSED" and item.id in rework_ids for item in terminal)
    rework_sent = len(rework_ids)

    step_counts: dict[int, dict[str, Any]] = {}
    for log in logs:
        row = step_counts.setdefault(log.step_number, {"step_number": log.step_number, "title": log.step_title, "pass": 0, "borderline": 0, "fail": 0})
        verdict = log.verdict.lower()
        if verdict in {"pass", "borderline", "fail"}:
            row[verdict] += 1

    causes: dict[str, int] = {}
    for approval in approvals:
        causes[approval.escalation_reason] = causes.get(approval.escalation_reason, 0) + 1

    batch_rows: list[dict[str, Any]] = []
    all_session_ids = [session.id for session in batch_sessions if session.id is not None]
    all_approvals = db.exec(select(HumanApproval).where(HumanApproval.session_id.in_(all_session_ids))).all() if all_session_ids else []
    for item in batches:
        related = [session for session in batch_sessions if session.batch_number == item.batch_number]
        finals = [session for session in related if session.status in {"PASSED", "REWORK", "REJECTED"}]
        related_ids = {session.id for session in related}
        rework_session_ids = {approval.session_id for approval in all_approvals if approval.session_id in related_ids and approval.decision == "SEND_TO_REWORK"}
        rework_total = len(rework_session_ids)
        recovered = sum(session.status == "PASSED" and session.id in rework_session_ids for session in finals)
        batch_rows.append({
            "batch_number": item.batch_number,
            "total_batch_units": item.total_batch_units,
            "inspected_units": len(related),
            "passed": sum(session.status == "PASSED" for session in finals),
            "rework": sum(session.status == "REWORK" for session in finals),
            "rejected": sum(session.status == "REJECTED" for session in finals),
            "rework_sent": rework_total,
            "rework_recovered": recovered,
            "webhook_status": item.webhook_status,
            "completion": len(related) >= item.total_batch_units,
        })

    return {
        "selected_batch": batch_number,
        "batches": batch_rows,
        "metrics": {
            "first_pass_rate": round(first_pass / len(terminal) * 100, 1) if terminal else None,
            "first_pass_units": first_pass,
            "terminal_units": len(terminal),
            "inspected_units": len(sessions),
            "borderline_cases": len({log.session_id for log in logs if log.verdict == "BORDERLINE"}),
            "rejected_units": sum(item.status == "REJECTED" for item in sessions),
            "rework_sent": rework_sent,
            "rework_recovered": pass_after_rework,
        },
        "step_distribution": sorted(step_counts.values(), key=lambda item: item["step_number"]),
        "escalation_causes": [{"reason": reason, "count": count} for reason, count in sorted(causes.items(), key=lambda item: item[1], reverse=True)],
    }


@app.get("/api/reports/inspections")
def inspection_report(
    db: DbSession,
    _role: SupervisorRole,
    q: str = Query(default="", max_length=160),
    verdict: str = Query(default="ALL", pattern="^(ALL|PASSED|REWORK|REJECTED)$"),
    limit: int = Query(default=100, ge=1, le=250),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    query = select(InspectionSession)
    if verdict != "ALL":
        query = query.where(InspectionSession.status == verdict)
    search = q.strip()
    if search:
        pattern = f"%{search}%"
        matching_notes = select(InspectionStepLog.session_id).where(InspectionStepLog.inspector_notes.ilike(pattern))
        matching_supervisor_notes = select(HumanApproval.session_id).where(HumanApproval.supervisor_notes.ilike(pattern))
        query = query.where(
            (InspectionSession.serial_number.ilike(pattern))
            | (InspectionSession.batch_number.ilike(pattern))
            | InspectionSession.id.in_(matching_notes)
            | InspectionSession.id.in_(matching_supervisor_notes)
        )
    total = db.exec(select(func.count()).select_from(query.order_by(None).subquery())).one()
    sessions = db.exec(query.order_by(InspectionSession.updated_at.desc()).offset(offset).limit(limit)).all()
    rows: list[dict[str, Any]] = []
    for inspection in sessions:
        latest_log = db.exec(select(InspectionStepLog).where(InspectionStepLog.session_id == inspection.id).order_by(InspectionStepLog.id.desc()).limit(1)).first()
        rows.append({
            "id": inspection.id,
            "serial_number": inspection.serial_number,
            "batch_number": inspection.batch_number,
            "sku_code": inspection.sku_code,
            "status": inspection.status,
            "wms_status": inspection.wms_status,
            "label_unlocked": inspection.label_unlocked,
            "created_at": inspection.created_at.isoformat(),
            "updated_at": inspection.updated_at.isoformat(),
            "latest_verdict": latest_log.verdict if latest_log else None,
            "latest_notes": latest_log.inspector_notes if latest_log else "",
        })
    return {"items": rows, "count": total, "limit": limit, "offset": offset}


@app.post("/api/supervisor/decide/{session_id}")
async def decide(session_id: int, body: SupervisorDecision, request: Request, db: DbSession, _role: SupervisorRole) -> dict[str, Any]:
    inspection = db.get(InspectionSession, session_id)
    if inspection is None:
        raise HTTPException(status_code=404, detail="Sesi inspeksi tidak ditemukan.")
    if inspection.status != "PENDING_APPROVAL":
        raise HTTPException(status_code=409, detail="Sesi tidak sedang menunggu persetujuan.")
    ticket = db.exec(select(HumanApproval).where(HumanApproval.session_id == session_id, HumanApproval.decision.is_(None)).order_by(HumanApproval.id.desc())).first()
    if ticket is None:
        raise HTTPException(status_code=409, detail="Tiket persetujuan tidak ditemukan.")
    try:
        await resume_inspection(request.app.state.graph, inspection.thread_id,
                                {"decision": body.decision, "supervisor_notes": body.supervisor_notes})
    except Exception as exc:
        logger.exception("Resume graph gagal untuk sesi %s", session_id)
        raise HTTPException(status_code=500, detail=f"Graph gagal dilanjutkan: {type(exc).__name__}.") from exc
    db.expire_all()
    return _session_detail(db, db.get(InspectionSession, session_id))


@app.post("/api/mock/webhook-receiver")
async def webhook_receiver(request: Request, payload: dict[str, Any]) -> dict[str, Any]:
    request.app.state.webhook_events.append(payload)
    return {"accepted": True, "received_count": len(request.app.state.webhook_events)}


@app.get("/api/mock/wms-status")
def wms_status(db: DbSession, serial_number: str | None = None) -> list[dict[str, Any]]:
    query = select(InspectionSession)
    if serial_number:
        query = query.where(InspectionSession.serial_number == serial_number)
    inspections = db.exec(query.order_by(InspectionSession.updated_at.desc())).all()
    return [{"serial_number": item.serial_number, "batch_number": item.batch_number, "wms_status": item.wms_status,
             "label_unlocked": item.label_unlocked} for item in inspections]


@app.post("/api/supervisor/webhook-retry/{batch_number}")
async def retry_webhook(batch_number: str, db: DbSession, _role: SupervisorRole) -> dict[str, Any]:
    batch = db.get(Batch, batch_number)
    if batch is None:
        raise HTTPException(status_code=404, detail="Batch tidak ditemukan.")
    if batch.webhook_status == "SENT":
        raise HTTPException(status_code=409, detail="Alert untuk batch ini sudah berhasil dikirim.")
    related = db.exec(select(InspectionSession).where(InspectionSession.batch_number == batch_number).order_by(InspectionSession.id.desc())).first()
    if related is None:
        raise HTTPException(status_code=409, detail="Tidak ada sesi untuk mencatat retry webhook.")
    await _send_batch_alert(batch, related.id, db)
    db.add(batch)
    db.commit()
    return {"batch_number": batch_number, "webhook_status": batch.webhook_status, "payload": batch.webhook_payload}
