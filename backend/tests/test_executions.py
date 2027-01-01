import asyncio
import json

import pytest

from app.core.settings import Settings
from app.engine.forest import SERVER_INTERRUPTED, USER_CANCELLED, ForestEngine
from app.models.config import ExecutionOptions, StartExecution
from app.providers.mock import MockProvider
from app.services.executions import ExecutionService
from app.services.storage import LocalStore


def service_for(tmp_path, **settings):
    return ExecutionService(Settings(_env_file=None, **settings), LocalStore(tmp_path))


def assert_finished(run, status):
    assert run.status == status
    assert run.finished_at is not None
    assert run.duration_ms is not None and run.duration_ms >= 0
    assert all(node.status not in ("pending", "running") for node in run.nodes)
    assert len(run.trees) == len(run.config.trees)


async def test_cancel_before_task_starts_is_persisted_and_releases_capacity(tmp_path):
    service = service_for(tmp_path, max_active_runs=1)
    run = service.start(
        StartExecution(
            forest_id="customer-support",
            input={"message": "private-cancel-input"},
            expected_label="billing",
        )
    )
    # No yield before cancellation: work() has not entered its try/finally block.
    assert await service.cancel(run.id) is run
    assert_finished(run, "cancelled")
    assert run.error == USER_CANCELLED
    assert run.model_calls == 0
    assert run.correct is None
    assert run.aggregate.value is None
    assert all(node.status == "skipped" for node in run.nodes)
    assert all(tree.status == "cancelled" for tree in run.trees)
    assert not service.tasks
    assert not service._cancel_requested
    assert service.store.run(run.id).status == "cancelled"
    assert service.store.trace(run.id)[-1]["status"] == "cancelled"
    for path in tmp_path.rglob("*"):
        if path.is_file():
            assert "private-cancel-input" not in path.read_text(encoding="utf-8")

    next_run = service.start(
        StartExecution(
            forest_id="customer-support", input={}, options=ExecutionOptions(mock_latency_ms=0)
        )
    )
    await service.tasks[next_run.id]
    assert_finished(next_run, "completed")


async def test_cancel_running_keeps_completed_trees_and_redacts_trace(tmp_path, monkeypatch):
    service = service_for(tmp_path, provider_concurrency=1)
    second_call = asyncio.Event()
    stopped = asyncio.Event()
    original = MockProvider.evaluate
    calls = 0

    async def block_second(provider, questions, state, on_attempt):
        nonlocal calls
        calls += 1
        if calls == 1:
            return await original(provider, questions, state, on_attempt)
        on_attempt()
        second_call.set()
        try:
            await asyncio.Event().wait()
        finally:
            stopped.set()

    monkeypatch.setattr(MockProvider, "evaluate", block_second)
    run = service.start(
        StartExecution(
            forest_id="customer-support",
            input={"message": "private-active-cancel invoice"},
            expected_label="billing",
            options=ExecutionOptions(mode="sequential", mock_latency_ms=0),
        )
    )
    await asyncio.wait_for(second_call.wait(), timeout=1)
    await service.cancel(run.id)
    assert stopped.is_set()
    assert_finished(run, "cancelled")
    assert run.trees[0].status == "completed"
    assert run.trees[0].output == "billing"
    assert run.trees[0].path
    assert all(tree.status == "cancelled" for tree in run.trees[1:])
    assert run.model_calls == 2
    assert run.correct is None
    assert run.aggregate.value is None
    cancelled = [node for node in run.nodes if node.status == "cancelled"]
    assert len(cancelled) == 1
    assert cancelled[0].error == USER_CANCELLED
    assert cancelled[0].latency_ms is not None
    assert service.store.run(run.id).trees == run.trees
    events = service.store.trace(run.id)
    assert events[-1]["event"] == "execution_finished"
    assert events[-1]["status"] == "cancelled"
    assert "private-active-cancel" not in json.dumps(events)
    assert not service.tasks

    # The cancelled provider released the global slot as well as the run admission slot.
    monkeypatch.setattr(MockProvider, "evaluate", original)
    next_run = service.start(
        StartExecution(
            forest_id="customer-support", input={}, options=ExecutionOptions(mock_latency_ms=0)
        )
    )
    await asyncio.wait_for(service.tasks[next_run.id], timeout=1)
    assert_finished(next_run, "completed")


@pytest.mark.parametrize("started", [False, True])
async def test_shutdown_finalizes_queued_and_running_runs(tmp_path, monkeypatch, started):
    service = service_for(tmp_path)
    provider_started = asyncio.Event()

    async def blocking(_provider, _questions, _state, on_attempt):
        on_attempt()
        provider_started.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(MockProvider, "evaluate", blocking)
    run = service.start(StartExecution(forest_id="customer-support", input={}))
    if started:
        await asyncio.wait_for(provider_started.wait(), timeout=1)
    await service.close()
    assert_finished(run, "failed")
    assert run.error == SERVER_INTERRUPTED
    assert service.store.run(run.id).status == "failed"
    assert not service.tasks
    assert not service._cancel_requested


async def test_cancel_finished_run_is_idempotent_and_missing_run_is_not_created(tmp_path):
    service = service_for(tmp_path)
    run = service.start(
        StartExecution(
            forest_id="customer-support", input={}, options=ExecutionOptions(mock_latency_ms=0)
        )
    )
    await service.tasks[run.id]
    before = run.model_dump()
    events = service.store.trace(run.id)
    assert (await service.cancel(run.id)).model_dump() == before
    assert (await service.cancel(run.id)).model_dump() == before
    assert service.store.trace(run.id) == events
    with pytest.raises(FileNotFoundError):
        await service.cancel("unknown")
    with pytest.raises(ValueError):
        await service.cancel("../outside")


def test_restart_recovery_finishes_node_tree_and_run_states(tmp_path, support):
    service = service_for(tmp_path)
    run = ForestEngine().create(support, StartExecution(forest_id=support.id, input={}))
    run.status = "running"
    run.nodes[0].status = "running"
    run.nodes[0].order = 1
    run.nodes[0].started_ms = 12
    run.nodes[0].attempts = 1
    service.store.save_run(run, persist_inputs=False)
    service.recover()
    recovered = service.store.run(run.id)
    assert_finished(recovered, "failed")
    assert recovered.error == "Server stopped before execution finished"
    assert recovered.nodes[0].status == "failed"
    assert recovered.nodes[0].error == recovered.error
    assert recovered.trees[0].path == [run.nodes[0].node_id]
    assert recovered.aggregate.missing == [tree.id for tree in support.trees]
    assert recovered.aggregate.value is None
    assert recovered.duration_ms == 12
    assert recovered.input_tokens is None
    assert service.store.trace(run.id)[-1]["event"] == "execution_finished"
    assert service.store.trace(run.id)[-1]["status"] == "failed"


async def test_start_freezes_provided_configuration_request_and_input(tmp_path, support):
    service = service_for(tmp_path)
    request = StartExecution(
        forest_id=support.id,
        input={"message": "invoice", "nested": {"value": "original"}},
        options=ExecutionOptions(mock_latency_ms=0),
    )
    run = service.start(request, config=support)
    request.input["nested"]["value"] = "edited"
    request.options.mock_scenario = "error"
    support.name = "Edited while execution is queued"
    support.trees[0].nodes[0].questions[0].instructions = "Changed"
    await service.tasks[run.id]
    assert_finished(run, "completed")
    assert run.input_data["nested"]["value"] == "original"
    assert run.options.mock_scenario == "auto"
    assert run.config.name != support.name
    assert run.config.trees[0].nodes[0].questions[0].instructions != "Changed"


def test_start_rejects_mismatched_configuration(tmp_path, support):
    service = service_for(tmp_path)
    with pytest.raises(ValueError, match="IDs must match"):
        service.start(StartExecution(forest_id="different", input={}), config=support)
    assert not service.tasks
    assert service.store.recent() == []
