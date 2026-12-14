import sqlite3
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

import app.agent.graph as graph_module
from app.config import CHECKPOINT_DATABASE_PATH, DATABASE_PATH
from app.main import app


def test_sequential_pass_and_native_hitl_resume(monkeypatch: pytest.MonkeyPatch) -> None:
    suffix = uuid4().hex[:8]
    sent_payloads: list[tuple[str, dict[str, Any]]] = []

    class MockWebhookClient:
        def __init__(self, timeout: float):
            self.timeout = timeout

        async def __aenter__(self) -> "MockWebhookClient":
            return self

        async def __aexit__(self, *args: object) -> None:
            return None

        async def post(self, url: str, json: dict[str, Any]) -> httpx.Response:
            sent_payloads.append((url, json))
            return httpx.Response(200, request=httpx.Request("POST", url))

    monkeypatch.setattr(graph_module.httpx, "AsyncClient", MockWebhookClient)
    monkeypatch.setattr(graph_module, "WEBHOOK_URL", "https://mock.invalid/receiver")
    monkeypatch.setattr(graph_module, "GOOGLE_API_KEY", "")
    with TestClient(app) as client:
        assert client.get("/api/products").status_code == 200
        assert client.post("/api/inspections/start", json={"batch_number": f"PASS-{suffix}", "serial_number": f"PASS-SN-{suffix}", "total_batch_units": 100}, headers={"X-Role": "staff"}).status_code == 201
        started = client.post("/api/inspections/start", json={"batch_number": f"PASS-{suffix}", "serial_number": f"PASS-SN-{suffix}", "total_batch_units": 100}, headers={"X-Role": "staff"})
        assert started.status_code == 409
        assert started.json()["detail"]["existing_session"]["serial_number"] == f"PASS-SN-{suffix}"

        response = client.post("/api/inspections/start", json={"batch_number": f"PASS-{suffix}", "serial_number": f"PASS-OK-{suffix}", "total_batch_units": 100}, headers={"X-Role": "staff"})
        session_id = response.json()["id"]
        assert client.post(f"/api/inspections/{session_id}/step", json={"step_number": 2, "input_value": 50}, headers={"X-Role": "staff"}).status_code == 409
        for number, value in [(1, 12.0), (2, 50), (3, True), (4, "layak")]:
            response = client.post(f"/api/inspections/{session_id}/step", json={"step_number": number, "input_value": value}, headers={"X-Role": "staff"})
            assert response.status_code == 200, response.text
        complete = response.json()
        assert complete["status"] == "PASSED"
        assert complete["label_unlocked"] is True
        assert complete["wms_status"] == "READY_TO_SHIP"

        borderline = client.post("/api/inspections/start", json={"batch_number": f"BORDER-{suffix}", "serial_number": f"BORDER-SN-{suffix}", "total_batch_units": 100}, headers={"X-Role": "staff"})
        borderline_id = borderline.json()["id"]
        response = client.post(f"/api/inspections/{borderline_id}/step", json={"step_number": 1, "input_value": 11.3, "inspector_notes": "Pengukuran dekat batas spesifikasi."}, headers={"X-Role": "staff"})
        assert response.status_code == 200, response.text
        assert response.json()["status"] == "PENDING_APPROVAL"
        assert response.json()["label_unlocked"] is False
        assert "mode deterministik aktif" in response.json()["step_logs"][-1]["ai_reasoning"].casefold()
        pending = client.get("/api/supervisor/pending", headers={"X-Role": "supervisor"}).json()
        assert any(item["id"] == borderline_id for item in pending)
        denied = client.post(f"/api/supervisor/decide/{borderline_id}", json={"decision": "APPROVED_PASS"}, headers={"X-Role": "staff"})
        assert denied.status_code == 403
        resumed = client.post(f"/api/supervisor/decide/{borderline_id}", json={"decision": "APPROVED_PASS", "supervisor_notes": "Hasil diverifikasi ulang."}, headers={"X-Role": "supervisor"})
        assert resumed.status_code == 200, resumed.text
        assert resumed.json()["status"] == "IN_PROGRESS"
        assert resumed.json()["current_step"] == 2
        for number, value in [(2, 50), (3, True), (4, "layak")]:
            resumed = client.post(f"/api/inspections/{borderline_id}/step", json={"step_number": number, "input_value": value}, headers={"X-Role": "staff"})
            assert resumed.status_code == 200, resumed.text
        assert resumed.json()["status"] == "PASSED"
        assert resumed.json()["label_unlocked"] is True

        for decision, expected_status in [("SEND_TO_REWORK", "REWORK"), ("REJECTED_SCRAP", "REJECTED")]:
            case_suffix = f"{suffix}-{expected_status}"
            case = client.post("/api/inspections/start", json={"batch_number": f"DECISION-{case_suffix}", "serial_number": f"DECISION-SN-{case_suffix}", "total_batch_units": 100}, headers={"X-Role": "staff"}).json()
            pending_case = client.post(f"/api/inspections/{case['id']}/step", json={"step_number": 1, "input_value": 11.3}, headers={"X-Role": "staff"})
            assert pending_case.status_code == 200 and pending_case.json()["status"] == "PENDING_APPROVAL"
            decided = client.post(f"/api/supervisor/decide/{case['id']}", json={"decision": decision}, headers={"X-Role": "supervisor"})
            assert decided.status_code == 200, decided.text
            assert decided.json()["status"] == expected_status
            assert decided.json()["wms_status"] == "QUARANTINE"
            assert decided.json()["label_unlocked"] is False
            if decision == "SEND_TO_REWORK":
                duplicate = client.post("/api/inspections/start", json={"batch_number": f"DECISION-{case_suffix}", "serial_number": f"DECISION-SN-{case_suffix}", "total_batch_units": 100}, headers={"X-Role": "staff"})
                assert duplicate.status_code == 409
                assert duplicate.json()["detail"]["existing_session"]["id"] == case["id"]
                reopened = client.post(f"/api/inspections/{case['id']}/rework", headers={"X-Role": "staff"})
                assert reopened.status_code == 200, reopened.text
                assert reopened.json()["status"] == "IN_PROGRESS"
                assert reopened.json()["current_step"] == 1
                for number, value in [(1, 12.0), (2, 50), (3, True), (4, "layak")]:
                    reopened = client.post(f"/api/inspections/{case['id']}/step", json={"step_number": number, "input_value": value}, headers={"X-Role": "staff"})
                    assert reopened.status_code == 200, reopened.text
                assert reopened.json()["status"] == "PASSED"
                assert reopened.json()["label_unlocked"] is True
                assert any(action["tool_name"] == "start_rework_inspection" for action in reopened.json()["actions"])
                analytics = client.get(f"/api/analytics?batch_number=DECISION-{case_suffix}&batch_state=ACTIVE", headers={"X-Role": "supervisor"})
                assert analytics.status_code == 200, analytics.text
                assert analytics.json()["metrics"]["first_pass_rate"] == 0.0
                assert analytics.json()["metrics"]["rework_recovered"] == 1
                report = client.get(f"/api/reports/inspections?q=DECISION-SN-{case_suffix}&verdict=PASSED", headers={"X-Role": "supervisor"})
                assert report.status_code == 200, report.text
                assert [item["serial_number"] for item in report.json()["items"]] == [f"DECISION-SN-{case_suffix}"]
                assert client.get("/api/analytics", headers={"X-Role": "staff"}).status_code == 403

        rejected = client.post("/api/inspections/start", json={"batch_number": f"DEFECT-{suffix}", "serial_number": f"DEFECT-SN-{suffix}", "total_batch_units": 10}, headers={"X-Role": "staff"})
        rejected_id = rejected.json()["id"]
        failed = client.post(f"/api/inspections/{rejected_id}/step", json={"step_number": 1, "input_value": 5.0}, headers={"X-Role": "staff"})
        assert failed.status_code == 200, failed.text
        assert failed.json()["status"] == "PENDING_APPROVAL"
        assert failed.json()["wms_status"] == "QUARANTINE"
        assert failed.json()["label_unlocked"] is False
        assert failed.json()["step_logs"][-1]["verdict"] == "FAIL"
        pending_failures = client.get("/api/supervisor/pending", headers={"X-Role": "supervisor"}).json()
        assert any(item["id"] == rejected_id for item in pending_failures)
        supervisor_result = client.post(f"/api/supervisor/decide/{rejected_id}", json={"decision": "SEND_TO_REWORK"}, headers={"X-Role": "supervisor"})
        assert supervisor_result.status_code == 200, supervisor_result.text
        assert supervisor_result.json()["status"] == "REWORK"
        assert sent_payloads[-1][1]["defect_rate"] == 0.1
        assert sent_payloads[-1][1]["defect_count"] == 1
        assert supervisor_result.json()["actions"][-1]["status"] == "SENT"
        duplicate_alert = client.post(f"/api/supervisor/webhook-retry/DEFECT-{suffix}", headers={"X-Role": "supervisor"})
        assert duplicate_alert.status_code == 409
        assert len(sent_payloads) == 1

    with sqlite3.connect(DATABASE_PATH) as connection:
        business_tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    with sqlite3.connect(CHECKPOINT_DATABASE_PATH) as connection:
        checkpoint_tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert {"products_sop", "batches", "inspection_sessions", "inspection_step_logs", "human_approvals", "agent_action_logs"} <= business_tables
    assert {"checkpoints", "writes"} <= checkpoint_tables
