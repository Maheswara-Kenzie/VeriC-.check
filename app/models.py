"""SQLModel persistence models."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import Column, JSON
from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class ProductSOP(SQLModel, table=True):
    __tablename__ = "products_sop"

    id: int | None = Field(default=None, primary_key=True)
    sku_code: str = Field(index=True, unique=True)
    product_name: str
    sop_version: str
    sop_steps: list[dict[str, Any]] = Field(sa_column=Column(JSON, nullable=False))


class Batch(SQLModel, table=True):
    __tablename__ = "batches"

    batch_number: str = Field(primary_key=True)
    total_batch_units: int = Field(gt=0)
    defect_count: int = Field(default=0, ge=0)
    webhook_status: str = Field(default="NOT_SENT")
    webhook_payload: dict[str, Any] | None = Field(default=None, sa_column=Column(JSON, nullable=True))
    created_at: datetime = Field(default_factory=utcnow)


class InspectionSession(SQLModel, table=True):
    __tablename__ = "inspection_sessions"

    id: int | None = Field(default=None, primary_key=True)
    thread_id: str = Field(index=True, unique=True)
    batch_number: str = Field(foreign_key="batches.batch_number", index=True)
    serial_number: str = Field(index=True, unique=True)
    sku_code: str = Field(foreign_key="products_sop.sku_code")
    current_step: int = Field(default=1, ge=1)
    status: str = Field(default="IN_PROGRESS", index=True)
    label_unlocked: bool = Field(default=False)
    label_payload: dict[str, Any] | None = Field(default=None, sa_column=Column(JSON, nullable=True))
    wms_status: str = Field(default="QUARANTINE")
    defect_counted: bool = Field(default=False)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class InspectionStepLog(SQLModel, table=True):
    __tablename__ = "inspection_step_logs"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="inspection_sessions.id", index=True)
    step_number: int = Field(ge=1)
    step_title: str
    input_value: Any = Field(sa_column=Column(JSON, nullable=False))
    inspector_notes: str = Field(default="")
    verdict: str
    ai_reasoning: str
    created_at: datetime = Field(default_factory=utcnow)


class HumanApproval(SQLModel, table=True):
    __tablename__ = "human_approvals"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="inspection_sessions.id", index=True)
    step_number: int = Field(ge=1)
    escalation_reason: str
    decision: str | None = Field(default=None)
    supervisor_notes: str = Field(default="")
    decided_at: datetime | None = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)


class AgentActionLog(SQLModel, table=True):
    __tablename__ = "agent_action_logs"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="inspection_sessions.id", index=True)
    tool_name: str
    payload: dict[str, Any] = Field(sa_column=Column(JSON, nullable=False))
    status: str
    executed_at: datetime = Field(default_factory=utcnow)
