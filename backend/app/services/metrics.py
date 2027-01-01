from statistics import mean

from app.models.config import Model
from app.models.execution import ExecutionSummary


class MetricGroup(Model):
    total: int
    successes: int
    failures: int
    cancellations: int = 0
    average_latency_ms: float | None
    decisions: int
    model_calls: int
    fallback_count: int
    labeled_runs: int
    accuracy: float | None


class Metrics(Model):
    scope: str = "Most recent 1000 recorded runs, including current executions"
    all: MetricGroup
    mock: MetricGroup
    jev: MetricGroup


def group(runs: list[ExecutionSummary]) -> MetricGroup:
    finished = [r for r in runs if r.status in ("completed", "failed")]
    labeled = [r for r in finished if r.correct is not None]
    times = [r.duration_ms for r in finished if r.duration_ms is not None]
    return MetricGroup(
        total=len(runs),
        successes=sum(r.status == "completed" for r in finished),
        failures=sum(r.status == "failed" for r in finished),
        cancellations=sum(r.status == "cancelled" for r in runs),
        average_latency_ms=mean(times) if times else None,
        decisions=sum(r.decisions_evaluated for r in runs),
        model_calls=sum(r.model_calls for r in runs),
        fallback_count=sum(r.fallback_count for r in runs),
        labeled_runs=len(labeled),
        accuracy=mean(r.correct for r in labeled) if labeled else None,
    )


def metrics(runs: list[ExecutionSummary]) -> Metrics:
    return Metrics(
        all=group(runs),
        mock=group([r for r in runs if r.provider == "mock"]),
        jev=group([r for r in runs if r.provider == "jev"]),
    )
