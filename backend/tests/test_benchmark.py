from pydantic import TypeAdapter

from app.core.settings import PROJECT_ROOT
from app.models.config import ExecutionOptions, ForestConfig
from app.services.benchmark import LabeledExample, benchmark


async def test_comparable_architectures():
    root = PROJECT_ROOT / "examples/benchmarks"
    configs = [
        ForestConfig.model_validate_json((root / f"{s}.json").read_text())
        for s in ("single", "sequential", "parallel")
    ]
    examples = TypeAdapter(list[LabeledExample]).validate_json((root / "dataset.json").read_text())
    report = await benchmark(configs, examples, ExecutionOptions(mock_latency_ms=0))
    assert len(report["runs"]) == 15
    assert all(s["accuracy"] == 1 for s in report["summaries"])
    assert report["summaries"][0]["average_model_calls"] == 1
    assert report["summaries"][2]["average_model_calls"] == 3
