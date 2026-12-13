"""Idempotent starter data for local demonstrations."""

from typing import Any

from sqlmodel import Session, select

from app.database import engine
from app.models import Batch, HumanApproval, InspectionSession, InspectionStepLog, ProductSOP

DEMO_SOP_STEPS = [
    {"step_number": 1, "title": "Ukur tegangan keluaran", "type": "numeric", "parameter": "output_voltage_v", "unit": "V", "min": 11.4, "max": 12.6, "borderline_margin": 0.2},
    {"step_number": 2, "title": "Ukur ripple keluaran", "type": "numeric", "parameter": "output_ripple_mv", "unit": "mV", "min": 0, "max": 120, "borderline_margin": 20},
    {"step_number": 3, "title": "Uji indikator daya", "type": "boolean", "parameter": "power_indicator_ok", "expected": True},
    {"step_number": 4, "title": "Catat pemeriksaan fisik berbasis teks", "type": "text", "parameter": "physical_condition", "accepted_values": ["layak", "normal", "tidak ada cacat"]},
]


def seed_data() -> None:
    with Session(engine) as session:
        product = session.exec(select(ProductSOP).where(ProductSOP.sku_code == "ELC-PSU-12V")).first()
        if product is None:
            session.add(ProductSOP(sku_code="ELC-PSU-12V", product_name="Catu Daya 12V", sop_version="1.0-demo", sop_steps=DEMO_SOP_STEPS))
        batches = session.exec(select(Batch)).first()
        if batches is None:
            session.add(Batch(batch_number="DEMO-2026-001", total_batch_units=100, defect_count=2))
            session.add(Batch(batch_number="DEMO-2026-002", total_batch_units=50, defect_count=0))
        session.commit()


def requeue_unreviewed_failures() -> list[dict[str, Any]]:
    """Migrate prior automatic REWORK outcomes into suspended supervisor cases."""
    queued: list[dict[str, Any]] = []
    with Session(engine) as session:
        inspections = session.exec(select(InspectionSession).where(InspectionSession.status == "REWORK")).all()
        for inspection in inspections:
            approval = session.exec(select(HumanApproval.id).where(HumanApproval.session_id == inspection.id)).first()
            failure = session.exec(
                select(InspectionStepLog)
                .where(InspectionStepLog.session_id == inspection.id, InspectionStepLog.verdict == "FAIL")
                .order_by(InspectionStepLog.id.desc())
            ).first()
            if approval is not None or failure is None:
                continue
            inspection.status = "PENDING_APPROVAL"
            inspection.current_step = failure.step_number
            inspection.label_unlocked = False
            inspection.label_payload = None
            inspection.wms_status = "QUARANTINE"
            session.add(inspection)
            session.add(HumanApproval(
                session_id=inspection.id,
                step_number=failure.step_number,
                escalation_reason=failure.ai_reasoning or "Hasil FAIL lama memerlukan keputusan Supervisor.",
            ))
            queued.append({
                "session_id": inspection.id,
                "thread_id": inspection.thread_id,
                "sku_code": inspection.sku_code,
                "batch_number": inspection.batch_number,
                "serial_number": inspection.serial_number,
                "current_step": failure.step_number,
                "latest_input": failure.input_value,
                "latest_notes": failure.inspector_notes,
                "actions_triggered": [],
            })
        session.commit()
    return queued
