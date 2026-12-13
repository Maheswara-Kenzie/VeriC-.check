"""Deterministic calculations for QC decisions."""

from __future__ import annotations

from math import isclose, isfinite
from typing import Any, Literal

Verdict = Literal["PASS", "BORDERLINE", "FAIL"]


def validate_sop_parameter(step: dict[str, Any], value: Any) -> tuple[Verdict, str]:
    """Validate numeric, boolean, and text SOP inputs without LLM arithmetic."""
    kind = step.get("type")
    title = str(step.get("title", "Langkah SOP"))
    if kind == "numeric":
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not isfinite(value):
            return "FAIL", f"Nilai {title} harus berupa angka."
        minimum, maximum = step.get("min"), step.get("max")
        margin = step.get("borderline_margin", 0)
        if (any(isinstance(bound, bool) or not isinstance(bound, (int, float)) or not isfinite(bound) for bound in (minimum, maximum, margin))
                or minimum > maximum or margin < 0):
            return "FAIL", f"Konfigurasi toleransi {title} tidak valid."
        if minimum <= value <= maximum:
            return "PASS", f"Nilai {value} berada dalam rentang {minimum}–{maximum}."
        distance = minimum - value if value < minimum else value - maximum
        if distance <= margin or isclose(distance, margin, rel_tol=1e-12, abs_tol=1e-12):
            return "BORDERLINE", f"Nilai {value} melewati batas toleransi dalam margin {margin}."
        return "FAIL", f"Nilai {value} di luar batas toleransi {minimum}–{maximum}."
    if kind == "boolean":
        if not isinstance(value, bool):
            return "FAIL", f"Hasil {title} harus berupa boolean."
        expected = step.get("expected", True)
        return ("PASS", f"{title} sesuai.") if value is expected else ("FAIL", f"{title} tidak sesuai.")
    if kind == "text":
        if not isinstance(value, str) or not value.strip():
            return "FAIL", f"Catatan {title} harus berupa teks dan tidak boleh kosong."
        accepted = step.get("accepted_values", [])
        normalized = value.strip().casefold()
        if accepted and normalized not in {str(item).casefold() for item in accepted}:
            return "FAIL", f"Hasil teks {title} tidak termasuk nilai yang diizinkan."
        return "PASS", f"Hasil teks {title} tercatat."
    return "FAIL", f"Tipe langkah {title} tidak didukung."


def calculate_defect_rate(defect_count: int, total_batch_units: int) -> float:
    """Return defect ratio; invalid counts fail closed."""
    if total_batch_units <= 0 or defect_count < 0 or defect_count > total_batch_units:
        raise ValueError("Jumlah cacat dan total unit batch tidak valid.")
    return defect_count / total_batch_units


def batch_exceeds_defect_threshold(defect_count: int, total_batch_units: int) -> bool:
    """Return true only when defect ratio strictly exceeds 5%."""
    return calculate_defect_rate(defect_count, total_batch_units) > 0.05
