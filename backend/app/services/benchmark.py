"""CLI benchmark: identical labeled inputs, explicit architectures, no hidden model calls."""

import argparse
import asyncio
import json
from pathlib import Path
from statistics import mean

from pydantic import Field, TypeAdapter

from app.core.settings import PROJECT_ROOT, Settings
from app.engine.forest import ForestEngine
from app.models.config import ExecutionOptions, ForestConfig, Model, Scalar, StartExecution
from app.providers.jev import JevProvider
from app.providers.mock import MockProvider


class LabeledExample(Model):
    id: str = Field(min_length=1)
    input: dict
    expected_label: Scalar


async def benchmark(
    configs: list[ForestConfig],
    examples: list[LabeledExample],
    options: ExecutionOptions,
    repeats: int = 1,
) -> dict:
    settings, engine = Settings(), ForestEngine()
    provider = JevProvider(settings) if options.provider == "jev" else MockProvider(options)
    rows = []
    try:
        for config in configs:
            for repetition in range(repeats):
                for example in examples:
                    request = StartExecution(
                        forest_id=config.id,
                        input=example.input,
                        options=options,
                        expected_label=example.expected_label,
                    )
                    run = await engine.execute(
                        engine.create(config, request), request.input, provider
                    )
                    rows.append(
                        dict(
                            architecture=config.id,
                            example_id=example.id,
                            repetition=repetition,
                            provider=options.provider,
                            model=next((n.model for n in run.nodes if n.model), None),
                            correct=run.correct,
                            status=run.status,
                            duration_ms=run.duration_ms,
                            model_calls=run.model_calls,
                            decisions=run.decisions_evaluated,
                            fallback_count=run.fallback_count,
                            cost_usd=run.cost_usd,
                            node_latency_ms={
                                f"{n.tree_id}/{n.node_id}": n.latency_ms
                                for n in run.nodes
                                if n.attempts
                            },
                            label=run.aggregate.label,
                            peak_concurrency=run.peak_concurrency,
                        )
                    )
    finally:
        if isinstance(provider, JevProvider):
            await provider.close()
    summaries = []
    for config in configs:
        subset = [r for r in rows if r["architecture"] == config.id]
        summaries.append(
            dict(
                architecture=config.id,
                samples=len(subset),
                accuracy=mean(r["correct"] for r in subset),
                average_latency_ms=mean(r["duration_ms"] for r in subset),
                average_model_calls=mean(r["model_calls"] for r in subset),
                failure_rate=mean(r["status"] == "failed" for r in subset),
                fallback_frequency=mean(r["fallback_count"] > 0 for r in subset),
                total_cost_usd=sum(r["cost_usd"] for r in subset)
                if all(r["cost_usd"] is not None for r in subset)
                else None,
            )
        )
    return dict(
        provider=options.provider,
        criterion="Exact aggregate label match; failures count as incorrect",
        caveat="Mock results test orchestration, not model quality.",
        options=options.model_dump(),
        summaries=summaries,
        runs=rows,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dataset", type=Path, default=PROJECT_ROOT / "examples/benchmarks/dataset.json"
    )
    parser.add_argument("--configs", type=Path, nargs="+")
    parser.add_argument("--provider", choices=["mock", "jev"], default="mock")
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--output", type=Path, default=PROJECT_ROOT / "artifacts/benchmark.json")
    args = parser.parse_args()
    if not 1 <= args.repeats <= 100:
        parser.error("--repeats must be between 1 and 100")
    paths = args.configs or [
        PROJECT_ROOT / f"examples/benchmarks/{n}.json" for n in ("single", "sequential", "parallel")
    ]
    configs = [ForestConfig.model_validate_json(p.read_text(encoding="utf-8")) for p in paths]
    examples = TypeAdapter(list[LabeledExample]).validate_json(
        args.dataset.read_text(encoding="utf-8")
    )
    if not examples or len(examples) > 10000:
        parser.error("Dataset must contain 1–10000 examples")
    report = asyncio.run(
        benchmark(configs, examples, ExecutionOptions(provider=args.provider), args.repeats)
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report["summaries"], indent=2))
    print(f"Report: {args.output}")


if __name__ == "__main__":
    main()
