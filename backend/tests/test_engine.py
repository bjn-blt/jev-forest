import asyncio

import pytest

from app.core.settings import PROJECT_ROOT
from app.engine.aggregator import DecisionAggregator
from app.engine.forest import ForestEngine
from app.models.config import ExecutionOptions, ForestConfig, StartExecution
from app.models.execution import TreeResult
from app.providers.mock import MockProvider


async def run(config, data=None, **options):
    opts = ExecutionOptions(mock_latency_ms=0, **options)
    request = StartExecution(forest_id=config.id, input=data or config.sample_input, options=opts)
    engine = ForestEngine()
    return await engine.execute(engine.create(config, request), request.input, MockProvider(opts))


async def test_batched_questions_and_hierarchical_branch(support):
    result = await run(support)
    assert result.status == "completed"
    assert result.aggregate.label == "priority"
    assert result.model_calls == 5
    assert result.decisions_evaluated == 6
    assert result.peak_concurrency == 4
    specialist = next(
        n for n in result.nodes if n.tree_id == "escalation" and n.node_id == "specialist"
    )
    assert "gate" in specialist.input_state["decisions"]
    assert specialist.status == "completed"
    assert any(n.status == "skipped" for n in result.nodes)
    assert sorted(n.order for n in result.nodes if n.order) == list(range(1, 10))


@pytest.mark.parametrize(
    "message,label",
    [
        ("Security breach, stolen credentials", "security"),
        ("Please explain my invoice", "billing"),
        ("An error in settings", "technical"),
        ("Where are your tutorials?", "general"),
    ],
)
async def test_branch_routes(support, message, label):
    result = await run(support, {"message": message})
    assert result.aggregate.label == label


async def test_concurrency_bound_and_sequential_semantics(support):
    parallel = await run(support, max_concurrency=2)
    sequential = await run(support, mode="sequential")
    assert parallel.peak_concurrency == 2
    assert sequential.peak_concurrency == 1
    assert parallel.aggregate == sequential.aggregate


async def test_fallback_and_unhandled_failure(support):
    result = await run(support, mock_scenario="error")
    assert result.status == "completed"
    assert result.aggregate.label == "manual_review"
    assert result.fallback_count == 4
    assert sum(n.status == "failed" for n in result.nodes) == 4
    # Keep unreachable fallback terminals removed so the modified graph remains valid.
    data = support.model_dump()
    tree = data["trees"][0]
    tree["nodes"][0]["error_target"] = None
    tree["nodes"] = [n for n in tree["nodes"] if n["id"] != "manual_review"]
    result = await run(ForestConfig.model_validate(data), mock_scenario="error")
    assert result.status == "failed"
    assert result.aggregate.missing == ["intent"]
    assert result.aggregate.value is None


@pytest.mark.parametrize(
    "options",
    [
        {"max_model_calls": 1},
        {"max_depth": 1},
        {"max_runtime_seconds": 0.05, "mock_scenario": "slow"},
    ],
)
async def test_limits(support, options):
    request = StartExecution(
        forest_id=support.id, input=support.sample_input, options=ExecutionOptions(**options)
    )
    engine = ForestEngine()
    result = await engine.execute(
        engine.create(support, request), request.input, MockProvider(request.options)
    )
    assert result.status == "failed"
    assert result.model_calls <= request.options.max_model_calls
    assert all(n.status not in ("pending", "running") for n in result.nodes)
    assert result.fallback_count == 0  # Budget exhaustion cannot consume more model calls.


async def test_cancellation_finalizes_state(support):
    engine = ForestEngine()
    req = StartExecution(
        forest_id=support.id, input={}, options=ExecutionOptions(mock_latency_ms=1000)
    )
    result = engine.create(support, req)
    task = asyncio.create_task(engine.execute(result, {}, MockProvider(req.options)))
    await asyncio.sleep(0.01)
    task.cancel()
    await task
    assert result.status == "failed"
    assert all(n.status not in ("pending", "running") for n in result.nodes)


async def test_explicit_user_cancellation_preserves_tree_paths(support):
    engine = ForestEngine()
    req = StartExecution(
        forest_id=support.id,
        input={},
        expected_label="billing",
        options=ExecutionOptions(mock_latency_ms=1000),
    )
    result = engine.create(support, req)
    started = asyncio.Event()
    cancellation_requested = False

    def trace(event):
        if event["event"] == "node_started":
            started.set()

    task = asyncio.create_task(
        engine.execute(
            result,
            {},
            MockProvider(req.options),
            trace,
            cancel_requested=lambda: cancellation_requested,
        )
    )
    await asyncio.wait_for(started.wait(), timeout=1)
    cancellation_requested = True
    task.cancel()
    await task
    assert result.status == "cancelled"
    assert result.correct is None
    assert all(tree.status == "cancelled" for tree in result.trees)
    assert all(tree.path for tree in result.trees)
    assert all(node.status not in ("pending", "running") for node in result.nodes)
    assert result.aggregate.value is None


@pytest.mark.parametrize("output,expected", [(1.0, True), (0.0, False), (True, 1.0)])
async def test_expected_labels_do_not_conflate_booleans_and_numbers(output, expected):
    config = ForestConfig.model_validate(
        {
            "id": "typed-labels",
            "name": "Typed labels",
            "trees": [
                {
                    "id": "one",
                    "name": "One",
                    "root": "result",
                    "nodes": [
                        {"id": "result", "name": "Result", "kind": "terminal", "output": output}
                    ],
                }
            ],
            "aggregation": {"method": "weighted_vote"},
        }
    )
    request = StartExecution(forest_id=config.id, input={}, expected_label=expected)
    engine = ForestEngine()
    result = await engine.execute(engine.create(config, request), {}, MockProvider(request.options))
    assert result.status == "completed"
    assert result.correct is False


async def test_startup_and_uncertainty(support):
    config = ForestConfig.model_validate_json(
        (PROJECT_ROOT / "examples/startup-evaluation.json").read_text()
    )
    result = await run(config)
    assert result.aggregate.value == 85
    assert result.aggregate.label == "promising"
    uncertain = await run(support, mock_scenario="uncertain")
    noul = next(n for n in uncertain.nodes if n.tree_id == "risk" and n.answers).answers["risk"]
    assert noul.yes_probability == 0.5
    assert noul.confidence is None


def test_aggregation_weighting_conflicts_and_ties(support):
    config = support.model_copy(deep=True)
    config.aggregation.method = "weighted_vote"
    results = [
        TreeResult(tree_id=t.id, status="completed", output="a" if i < 2 else "b")
        for i, t in enumerate(config.trees)
    ]
    tied = DecisionAggregator.aggregate(config, results)
    assert tied.label is None and tied.conflicts
    config.trees[0].weight = 2
    assert DecisionAggregator.aggregate(config, results).label == "a"
