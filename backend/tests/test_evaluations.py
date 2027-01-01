import asyncio

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app.core.settings import Settings
from app.main import create_app
from app.models.evaluation import EvaluationRequest
from app.services.evaluations import EvaluationService
from app.services.executions import ExecutionService
from app.services.storage import LocalStore


def request_body():
    return {
        "name": "Routing regression",
        "variants": [
            {"name": "Batched", "forest_id": "benchmark-single"},
            {"name": "Hierarchy", "forest_id": "benchmark-sequential"},
            {"name": "Forest", "forest_id": "benchmark-parallel"},
        ],
        "examples": [
            {
                "id": "refund",
                "input": {"message": "private-case invoice charge"},
                "expected_label": "billing",
            }
        ],
        "options": {"mock_latency_ms": 0},
    }


async def test_dataset_job_records_actual_runs_without_inputs(tmp_path):
    store = LocalStore(tmp_path)
    executions = ExecutionService(Settings(_env_file=None, typesafe_api_key=SecretStr("")), store)
    evaluations = EvaluationService(executions, store)
    report = evaluations.start(EvaluationRequest.model_validate(request_body()))
    await evaluations.tasks[report.id]
    assert report.status == "completed"
    assert report.total == report.completed == 3
    assert all(s.accuracy == 1 for s in report.summaries)
    assert [s.mean_model_calls for s in report.summaries] == [1, 3, 3]
    assert len(executions.recent()) == 3
    assert all(
        executions.get(r.execution_id).config.id.startswith("benchmark-") for r in report.rows
    )
    for path in tmp_path.rglob("*.json*"):
        assert "private-case" not in path.read_text()
    reloaded = EvaluationService(executions, store).get(report.id)
    assert reloaded.summaries == report.summaries


async def test_cancel_experiment_stops_inference(tmp_path):
    store = LocalStore(tmp_path)
    executions = ExecutionService(Settings(_env_file=None), store)
    evaluations = EvaluationService(executions, store)
    body = request_body()
    body["options"] = {"mock_latency_ms": 500}
    report = evaluations.start(EvaluationRequest.model_validate(body))
    for _ in range(100):
        if report.current_execution_id:
            break
        await asyncio.sleep(0.005)
    active = report.current_execution_id
    await evaluations.cancel(report.id)
    assert report.status == "cancelled"
    assert active and executions.get(active).status == "cancelled"
    assert not executions.tasks and not evaluations.tasks
    await evaluations.cancel(report.id)  # idempotent


async def test_shutdown_marks_experiment_and_child_interrupted(tmp_path):
    store = LocalStore(tmp_path)
    executions = ExecutionService(Settings(_env_file=None), store)
    evaluations = EvaluationService(executions, store)
    body = request_body()
    body["options"] = {"mock_latency_ms": 500}
    report = evaluations.start(EvaluationRequest.model_validate(body))
    for _ in range(100):
        if report.current_execution_id:
            break
        await asyncio.sleep(0.005)
    active = report.current_execution_id
    await evaluations.close()
    await executions.close()
    assert report.status == "failed"
    assert active and executions.get(active).status == "failed"


def test_dataset_requires_a_defined_output_label(tmp_path):
    from app.core.errors import ProviderError

    store = LocalStore(tmp_path)
    config = store.forest("customer-support")
    config.aggregation.method = "collect"
    store.save_forest(config)
    executions = ExecutionService(Settings(_env_file=None), store)
    body = request_body()
    body["variants"] = [{"name": "Unscorable", "forest_id": config.id}]
    with pytest.raises(ProviderError, match="requires an output label"):
        EvaluationService(executions, store).start(EvaluationRequest.model_validate(body))


@pytest.mark.parametrize("change", ["duplicate_case", "duplicate_variant", "too_many"])
def test_evaluation_constraints(change):
    body = request_body()
    if change == "duplicate_case":
        body["examples"] *= 2
    elif change == "duplicate_variant":
        body["variants"] *= 2
    else:
        body["examples"] = [{"id": str(i), "input": {}, "expected_label": "x"} for i in range(50)]
        body["repeats"] = 5
    with pytest.raises(ValidationError):
        EvaluationRequest.model_validate(body)


def test_evaluation_routes_and_missing_key(tmp_path):
    with TestClient(
        create_app(Settings(_env_file=None, typesafe_api_key=SecretStr("")), LocalStore(tmp_path))
    ) as client:
        preset = client.get("/api/evaluations/preset").json()
        assert len(preset["variants"]) == 3 and len(preset["examples"]) == 5
        assert client.get("/api/evaluations/absent").status_code == 404
        body = request_body()
        body["options"]["provider"] = "jev"
        assert client.post("/api/evaluations", json=body).status_code == 400
        assert client.get("/api/evaluations").json() == []


def test_cancel_route_and_snapshot_replay(tmp_path):
    import time

    store = LocalStore(tmp_path)
    with TestClient(create_app(Settings(_env_file=None), store)) as client:
        response = client.post(
            "/api/executions",
            json={
                "forest_id": "customer-support",
                "input": {},
                "options": {"mock_latency_ms": 1000},
            },
        )
        identifier = response.json()["id"]
        cancelled = client.post(f"/api/executions/{identifier}/cancel", json={}).json()
        assert cancelled["status"] == "cancelled"
        assert (
            client.post(f"/api/executions/{identifier}/cancel", json={}).json()["status"]
            == "cancelled"
        )
        # Changing the saved configuration must not change replay's architecture.
        changed = store.forest("customer-support")
        changed.name = "Changed after original run"
        store.save_forest(changed)
        replay = client.post(
            f"/api/executions/{identifier}/replay",
            json={
                "input": {"message": "invoice"},
                "options": {"mock_latency_ms": 0},
                "expected_label": "billing",
            },
        )
        assert replay.status_code == 202
        assert replay.json()["config"]["name"] == "Customer Support Forest"
        for _ in range(100):
            result = client.get(f"/api/executions/{replay.json()['id']}").json()
            if result["status"] == "completed":
                break
            time.sleep(0.005)
        assert result["correct"] is True
        assert client.get("/api/metrics").json()["all"]["cancellations"] == 1
