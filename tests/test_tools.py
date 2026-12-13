import pytest

from app.agent.tools import batch_exceeds_defect_threshold, calculate_defect_rate, validate_sop_parameter


def test_numeric_tolerance_edges() -> None:
    step = {"type": "numeric", "title": "tegangan", "min": 11.4, "max": 12.6, "borderline_margin": 0.2}
    assert validate_sop_parameter(step, 11.4)[0] == "PASS"
    assert validate_sop_parameter(step, 12.6)[0] == "PASS"
    assert validate_sop_parameter(step, 11.2)[0] == "BORDERLINE"
    assert validate_sop_parameter(step, 11.19)[0] == "FAIL"
    assert validate_sop_parameter(step, True)[0] == "FAIL"


def test_boolean_and_text_validation() -> None:
    assert validate_sop_parameter({"type": "boolean", "title": "indikator", "expected": True}, True)[0] == "PASS"
    assert validate_sop_parameter({"type": "boolean", "title": "indikator", "expected": True}, False)[0] == "FAIL"
    step = {"type": "text", "title": "kondisi", "accepted_values": ["layak"]}
    assert validate_sop_parameter(step, " Layak ")[0] == "PASS"
    assert validate_sop_parameter(step, "retak")[0] == "FAIL"


def test_defect_threshold_is_strictly_greater_than_five_percent() -> None:
    assert calculate_defect_rate(5, 100) == 0.05
    assert not batch_exceeds_defect_threshold(5, 100)
    assert batch_exceeds_defect_threshold(6, 100)


def test_invalid_defect_counts_fail_closed() -> None:
    with pytest.raises(ValueError):
        calculate_defect_rate(1, 0)
