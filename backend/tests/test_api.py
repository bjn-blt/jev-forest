import json
import time

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.settings import Settings
from app.main import create_app
from app.services.storage import LocalStore


@pytest.fixture
def client(tmp_path):
    settings = Settings(_env_file=None, typesafe_api_key=SecretStr(""))
    with TestClient(create_app(settings, LocalStore(tmp_path))) as c:
        yield c


def test_offline_workflow_and_redacted_persistence(client, tmp_path):
    assert client.get("/api/health").json()["jev_available"] is False
    assert len(client.get("/api/forests").json()) == 2
    config = client.get("/api/forests/customer-support").json()
    assert client.post("/api/forests/validate", json=config).status_code == 200
    config["id"] = "custom-support"
    assert client.put("/api/forests/custom-support", json=config).status_code == 200
    response = client.post(
        "/api/executions",
        json={
            "forest_id": config["id"],
            "input": {"message": "private-marker-123 invoice"},
            "options": {"mock_latency_ms": 0},
            "expected_label": "billing",
        },
    )
    assert response.status_code == 202
    identifier = response.json()["id"]
    for _ in range(100):
        run = client.get(f"/api/executions/{identifier}").json()
        if run["status"] in ("completed", "failed"):
            break
        time.sleep(0.01)
    assert run["aggregate"]["label"] == "billing"
    assert run["correct"] is True
    assert "private-marker-123" in json.dumps(run)
    trace = client.get(f"/api/executions/{identifier}/trace").json()
    assert trace[-1]["event"] == "execution_finished"
    for path in tmp_path.rglob("*"):
        if path.is_file():
            assert "private-marker-123" not in path.read_text()
    stats = client.get("/api/metrics").json()
    assert stats["mock"]["successes"] == 1
    assert stats["mock"]["accuracy"] == 1
    assert stats["jev"]["accuracy"] is None
    assert len(client.get("/api/executions").json()) == 1


def test_security_boundaries_and_errors(client):
    assert (
        client.post(
            "/api/executions",
            json={"forest_id": "customer-support", "input": {}, "options": {"provider": "jev"}},
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/executions", json={}, headers={"Origin": "https://evil.example"}
        ).status_code
        == 403
    )
    assert client.post("/api/executions", json={"x": "a" * 270000}).status_code == 413
    assert client.post("/api/executions", content="{}").status_code == 415
    invalid = client.post("/api/executions", json={"input": "secret-input"})
    assert invalid.status_code == 422
    assert "secret-input" not in invalid.text
    assert client.get("/api/forests/absent").status_code == 404
    assert client.get("/api/executions/..%5Coutside").status_code == 400
    assert client.get("/api/health", headers={"Host": "evil.example"}).status_code == 400
    assert client.get("/openapi.json").status_code == 200


def test_admission_limit(tmp_path):
    with TestClient(
        create_app(Settings(_env_file=None, max_active_runs=1), LocalStore(tmp_path))
    ) as client:
        body = {"forest_id": "customer-support", "input": {}, "options": {"mock_latency_ms": 1000}}
        assert client.post("/api/executions", json=body).status_code == 202
        assert client.post("/api/executions", json=body).status_code == 429


def test_storage_rejects_escape(tmp_path):
    store = LocalStore(tmp_path)
    with pytest.raises(ValueError):
        store.path("runs", "../../bad")


def test_restart_recovery_and_explicit_input_storage(tmp_path, support):
    from app.engine.forest import ForestEngine
    from app.models.config import StartExecution
    from app.services.executions import ExecutionService

    store = LocalStore(tmp_path)
    run = ForestEngine().create(support, StartExecution(forest_id=support.id, input={}))
    run.nodes[0].input_state = {"input": "explicitly-retained"}
    store.save_run(run, persist_inputs=True)
    assert store.run(run.id).nodes[0].input_state == {"input": "explicitly-retained"}
    service = ExecutionService(Settings(_env_file=None, persist_inputs=True), store)
    service.recover()
    assert store.run(run.id).status == "failed"


async def test_trace_storage_failure_cannot_leave_run_running(tmp_path, monkeypatch):
    from app.models.config import StartExecution
    from app.services.executions import ExecutionService

    store = LocalStore(tmp_path)

    def fail(_identifier, _event):
        raise OSError("disk full")

    monkeypatch.setattr(store, "append_trace", fail)
    service = ExecutionService(Settings(_env_file=None), store)
    run = service.start(StartExecution(forest_id="customer-support", input={}))
    await service.tasks[run.id]
    assert run.status == "failed"
    assert run.id not in service.tasks
    assert store.run(run.id).status == "failed"
