"""HTTP request and response models."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class ProductRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    sku_code: str
    product_name: str
    sop_version: str
    sop_steps: list[dict[str, Any]]


class InspectionStart(BaseModel):
    sku_code: str = "ELC-PSU-12V"
    batch_number: str = Field(min_length=1, max_length=80)
    serial_number: str = Field(min_length=1, max_length=120)
    total_batch_units: int | None = Field(default=None, gt=0)


class StepSubmission(BaseModel):
    step_number: int = Field(ge=1)
    input_value: bool | float | str
    inspector_notes: str = Field(default="", max_length=2000)


class SupervisorDecision(BaseModel):
    decision: Literal["APPROVED_PASS", "SEND_TO_REWORK", "REJECTED_SCRAP"]
    supervisor_notes: str = Field(default="", max_length=2000)


class BatchRead(BaseModel):
    batch_number: str
    total_batch_units: int
    defect_count: int
    defect_rate: float
    webhook_status: str
