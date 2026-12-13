"""Five-node LangGraph workflow with a native supervisor interrupt."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any, TypedDict

import httpx
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt
from sqlmodel import Session, select

from app.agent.tools import batch_exceeds_defect_threshold, calculate_defect_rate, validate_sop_parameter
from app.config import GOOGLE_API_KEY, GOOGLE_MODEL, WEBHOOK_URL
from app.database import engine
from app.models import AgentActionLog, Batch, HumanApproval, InspectionSession, InspectionStepLog, ProductSOP

logger = logging.getLogger(__name__)


class AgentState(TypedDict, total=False):
    session_id: int
    thread_id: str
    sku_code: str
    batch_number: str
    serial_number: str
    sop_steps: list[dict[str, Any]]
    current_step: int
    latest_input: Any
    latest_notes: str
    step_verdict: str
    ai_reasoning: str
    supervisor_decision: dict[str, Any]
    failure_status: str
    actions_triggered: list[str]


def _log_action(session: Session, session_id: int, tool: str, payload: dict[str, Any], status: str) -> None:
    session.add(AgentActionLog(session_id=session_id, tool_name=tool, payload=payload, status=status))


async def _note_suggests_anomaly(notes: str) -> bool | None:
    if not notes.strip() or not GOOGLE_API_KEY:
        return False
    try:
        from langchain_google_genai import ChatGoogleGenerativeAI
        from langchain_core.messages import HumanMessage, SystemMessage

        model = ChatGoogleGenerativeAI(model=GOOGLE_MODEL, google_api_key=GOOGLE_API_KEY)
        answer = await model.ainvoke([
            SystemMessage(content="Tinjau catatan QC berbahasa Indonesia. Jawab tepat satu kata: YA jika catatan mengindikasikan anomali keselamatan atau cacat; selain itu TIDAK. Jangan menilai ulang angka atau verdict deterministik."),
            HumanMessage(content=f"Catatan inspektur: {notes}"),
        ])
        return str(answer.content).strip().upper().startswith("YA")
    except Exception as exc:
        logger.warning("Analisis catatan LLM gagal (%s; status %s).", type(exc).__name__, getattr(exc, "status_code", "tidak tersedia"))
        return None


async def decompose_sop(state: AgentState) -> dict[str, Any]:
    with Session(engine) as db:
        product = db.exec(select(ProductSOP).where(ProductSOP.sku_code == state["sku_code"])).first()
        if product is None:
            raise ValueError(f"SOP untuk SKU {state['sku_code']} tidak ditemukan.")
        return {"sop_steps": product.sop_steps}


async def evaluate_step(state: AgentState) -> dict[str, Any]:
    step_number = state["current_step"]
    step = state["sop_steps"][step_number - 1]
    verdict, deterministic_reason = validate_sop_parameter(step, state["latest_input"])
    notes = state.get("latest_notes", "")
    anomaly = await _note_suggests_anomaly(notes) if verdict == "PASS" else False
    if anomaly is True:
        verdict = "BORDERLINE"
        reason = f"{deterministic_reason} Catatan inspektur mengindikasikan anomali; perlu tinjauan Supervisor."
    elif anomaly is None:
        reason = f"{deterministic_reason} Analisis catatan LLM gagal; mode deterministik aktif."
    elif GOOGLE_API_KEY and notes.strip() and verdict == "PASS":
        reason = f"{deterministic_reason} Catatan dianalisis; tidak ada indikasi yang menaikkan verdict."
    elif notes.strip() and not GOOGLE_API_KEY:
        reason = f"{deterministic_reason} Mode deterministik aktif; analisis catatan LLM tidak tersedia."
    else:
        reason = deterministic_reason
    with Session(engine) as db:
        log = db.exec(select(InspectionStepLog).where(
            InspectionStepLog.session_id == state["session_id"],
            InspectionStepLog.step_number == step_number,
        ).order_by(InspectionStepLog.id.desc())).first()
        if log is None:
            raise ValueError("Log langkah inspeksi tidak ditemukan.")
        log.verdict = verdict
        log.ai_reasoning = reason
        db.add(log)
        if verdict in {"BORDERLINE", "FAIL"}:
            inspection = db.get(InspectionSession, state["session_id"])
            if inspection is None:
                raise ValueError("Sesi inspeksi tidak ditemukan.")
            inspection.status = "PENDING_APPROVAL"
            ticket = db.exec(select(HumanApproval).where(
                HumanApproval.session_id == inspection.id,
                HumanApproval.step_number == step_number,
                HumanApproval.decision.is_(None),
            )).first()
            if ticket is None:
                db.add(HumanApproval(session_id=inspection.id, step_number=step_number, escalation_reason=reason))
            db.add(inspection)
        db.commit()
    return {"step_verdict": verdict, "ai_reasoning": reason}


async def human_approval_gate(state: AgentState) -> dict[str, Any]:
    response = interrupt({
        "session_id": state["session_id"],
        "step_number": state["current_step"],
        "verdict": state["step_verdict"],
        "reason": state["ai_reasoning"],
        "summary": f"Langkah {state['current_step']} memerlukan tinjauan Supervisor.",
        "options": ["APPROVED_PASS", "SEND_TO_REWORK", "REJECTED_SCRAP"],
    })
    if not isinstance(response, dict) or response.get("decision") not in {"APPROVED_PASS", "SEND_TO_REWORK", "REJECTED_SCRAP"}:
        raise ValueError("Payload keputusan Supervisor tidak valid.")
    decision = response["decision"]
    notes = str(response.get("supervisor_notes", ""))
    with Session(engine) as db:
        approval = db.exec(select(HumanApproval).where(
            HumanApproval.session_id == state["session_id"],
            HumanApproval.step_number == state["current_step"],
        ).order_by(HumanApproval.id.desc())).first()
        if approval is None:
            raise ValueError("Tiket persetujuan tidak ditemukan.")
        approval.decision = decision
        approval.supervisor_notes = notes
        approval.decided_at = datetime.now(timezone.utc)
        db.add(approval)
        _log_action(db, state["session_id"], "supervisor_decision", {"decision": decision, "step_number": state["current_step"], "notes": notes}, "COMPLETED")
        db.commit()
    return {"supervisor_decision": {"decision": decision, "supervisor_notes": notes}}


async def execute_pass_actions(state: AgentState) -> dict[str, Any]:
    actions: list[str] = []
    with Session(engine) as db:
        inspection = db.get(InspectionSession, state["session_id"])
        if inspection is None:
            raise ValueError("Sesi inspeksi tidak ditemukan.")
        if state.get("supervisor_decision", {}).get("decision") == "APPROVED_PASS":
            approval_log = db.exec(select(InspectionStepLog).where(
                InspectionStepLog.session_id == inspection.id,
                InspectionStepLog.step_number == state["current_step"],
            ).order_by(InspectionStepLog.id.desc())).first()
            if approval_log:
                _log_action(db, inspection.id, "approve_inspection_step", {"step_number": state["current_step"], "original_verdict": state["step_verdict"]}, "COMPLETED")
                actions.append("approve_inspection_step")
        all_steps_passed = state["current_step"] >= len(state["sop_steps"])
        if all_steps_passed:
            inspection.status = "PASSED"
            inspection.label_unlocked = True
            inspection.label_payload = {"label": "QC PASSED", "serial_number": inspection.serial_number, "sku_code": inspection.sku_code}
            inspection.wms_status = "READY_TO_SHIP"
            _log_action(db, inspection.id, "unlock_and_generate_qc_label", inspection.label_payload, "COMPLETED")
            _log_action(db, inspection.id, "update_wms_inventory", {"serial_number": inspection.serial_number, "status": "READY_TO_SHIP"}, "COMPLETED")
            actions.extend(["unlock_and_generate_qc_label", "update_wms_inventory"])
        else:
            inspection.status = "IN_PROGRESS"
            inspection.current_step += 1
        inspection.updated_at = datetime.now(timezone.utc)
        db.add(inspection)
        db.commit()
    return {"actions_triggered": actions, "current_step": state["current_step"] if all_steps_passed else state["current_step"] + 1}


def reopen_rework(db: Session, inspection: InspectionSession) -> None:
    """Restart QC from SOP step one while retaining prior logs and decisions."""
    if inspection.status != "REWORK":
        raise ValueError("Sesi tidak berstatus REWORK.")
    inspection.status = "IN_PROGRESS"
    inspection.current_step = 1
    inspection.label_unlocked = False
    inspection.label_payload = None
    inspection.wms_status = "QUARANTINE"
    inspection.updated_at = datetime.now(timezone.utc)
    db.add(inspection)
    _log_action(db, inspection.id, "start_rework_inspection", {
        "serial_number": inspection.serial_number,
        "restart_step": 1,
    }, "COMPLETED")
    db.commit()


async def _send_batch_alert(batch: Batch, session_id: int, db: Session) -> None:
    if not batch_exceeds_defect_threshold(batch.defect_count, batch.total_batch_units):
        return
    if batch.webhook_status == "SENT":
        return
    payload = {
        "batch_number": batch.batch_number,
        "defect_count": batch.defect_count,
        "total_batch_units": batch.total_batch_units,
        "defect_rate": calculate_defect_rate(batch.defect_count, batch.total_batch_units),
        "pesan": "Rasio cacat batch melebihi 5%; batch memerlukan pemeriksaan Supervisor.",
    }
    batch.webhook_payload = payload
    if not WEBHOOK_URL:
        batch.webhook_status = "FAILED"
        _log_action(db, session_id, "check_batch_defect_rate_and_alert", payload, "FAILED: URL webhook belum dikonfigurasi.")
        return
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.post(WEBHOOK_URL, json=payload)
            response.raise_for_status()
        batch.webhook_status = "SENT"
        _log_action(db, session_id, "check_batch_defect_rate_and_alert", payload, "SENT")
    except httpx.HTTPError as exc:
        batch.webhook_status = "FAILED"
        _log_action(db, session_id, "check_batch_defect_rate_and_alert", payload, f"FAILED: {type(exc).__name__}")


async def finalize_failure(state: AgentState) -> dict[str, Any]:
    decision = state.get("supervisor_decision", {}).get("decision")
    status = "REJECTED" if decision == "REJECTED_SCRAP" else "REWORK"
    with Session(engine) as db:
        inspection = db.get(InspectionSession, state["session_id"])
        batch = db.get(Batch, state["batch_number"])
        if inspection is None or batch is None:
            raise ValueError("Sesi atau batch tidak ditemukan.")
        if inspection.status in {"REWORK", "REJECTED"}:
            return {"failure_status": inspection.status}
        inspection.status = status
        inspection.label_unlocked = False
        inspection.label_payload = None
        inspection.wms_status = "QUARANTINE"
        if not inspection.defect_counted:
            batch.defect_count += 1
            inspection.defect_counted = True
        inspection.updated_at = datetime.now(timezone.utc)
        _log_action(db, inspection.id, "check_batch_defect_rate_and_alert", {"batch_number": batch.batch_number}, "EVALUATED")
        await _send_batch_alert(batch, inspection.id, db)
        db.add(inspection)
        db.add(batch)
        db.commit()
    return {"failure_status": status, "actions_triggered": ["check_batch_defect_rate_and_alert"]}


def _route_verdict(state: AgentState) -> str:
    if state["step_verdict"] in {"BORDERLINE", "FAIL"}:
        return "human_approval_gate"
    return "execute_pass_actions"


def _route_supervisor(state: AgentState) -> str:
    return "execute_pass_actions" if state.get("supervisor_decision", {}).get("decision") == "APPROVED_PASS" else "finalize_failure"


def build_graph(checkpointer: AsyncSqliteSaver) -> Any:
    builder = StateGraph(AgentState)
    builder.add_node("decompose_sop", decompose_sop)
    builder.add_node("evaluate_step", evaluate_step)
    builder.add_node("human_approval_gate", human_approval_gate)
    builder.add_node("execute_pass_actions", execute_pass_actions)
    builder.add_node("finalize_failure", finalize_failure)
    builder.add_edge(START, "decompose_sop")
    builder.add_edge("decompose_sop", "evaluate_step")
    builder.add_conditional_edges("evaluate_step", _route_verdict)
    builder.add_conditional_edges("human_approval_gate", _route_supervisor)
    builder.add_edge("execute_pass_actions", END)
    builder.add_edge("finalize_failure", END)
    return builder.compile(checkpointer=checkpointer)


async def run_inspection(graph: Any, state: AgentState) -> dict[str, Any]:
    config = {"configurable": {"thread_id": state["thread_id"]}}
    return await graph.ainvoke(state, config=config)


async def resume_inspection(graph: Any, thread_id: str, decision: dict[str, str]) -> dict[str, Any]:
    return await graph.ainvoke(Command(resume=decision), config={"configurable": {"thread_id": thread_id}})


def serialize_agent_state(state: AgentState) -> str:
    return json.dumps(state, ensure_ascii=False, default=str)
