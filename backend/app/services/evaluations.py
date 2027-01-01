import asyncio
import math
from statistics import mean
from uuid import uuid4

from pydantic import TypeAdapter

from app.core.errors import ProviderError
from app.models.config import StartExecution
from app.models.evaluation import (
    EvaluationCase,
    EvaluationPreset,
    EvaluationReport,
    EvaluationRequest,
    EvaluationRow,
    EvaluationSummary,
    EvaluationVariant,
)
from app.models.execution import utc_now
from app.services.executions import ExecutionService
from app.services.storage import LocalStore


def percentile(values: list[float], fraction: float) -> float | None:
    """Nearest-rank percentile, explicit even for small samples."""
    return sorted(values)[max(0, math.ceil(len(values) * fraction) - 1)] if values else None


def summarize(report: EvaluationReport) -> list[EvaluationSummary]:
    summaries = []
    for variant in report.variants:
        rows = [r for r in report.rows if r.variant == variant.name]
        scored = [r for r in rows if r.correct is not None]
        latencies = [
            r.duration_ms for r in rows if r.duration_ms is not None and r.status != "cancelled"
        ]
        summaries.append(
            EvaluationSummary(
                variant=variant.name,
                samples=len(rows),
                accuracy=mean(r.correct for r in scored) if scored else None,
                mean_latency_ms=mean(latencies) if latencies else None,
                p50_latency_ms=percentile(latencies, 0.5),
                p95_latency_ms=percentile(latencies, 0.95),
                mean_model_calls=mean(r.model_calls for r in rows) if rows else None,
                failures=sum(r.status == "failed" for r in rows),
                fallbacks=sum(r.fallback_count > 0 for r in rows),
                total_cost_usd=sum(r.cost_usd for r in rows)
                if rows and all(r.cost_usd is not None for r in rows)
                else None,
            )
        )
    return summaries


class EvaluationService:
    """One bounded dataset job at a time, sharing admission and inference limits with Studio."""

    def __init__(self, executions: ExecutionService, store: LocalStore):
        self.executions, self.store = executions, store
        self.tasks: dict[str, asyncio.Task] = {}
        self.live: dict[str, EvaluationReport] = {}
        self.closing = False

    def preset(self) -> EvaluationPreset:
        path = self.store.examples / "benchmarks/dataset.json"
        examples = TypeAdapter(list[EvaluationCase]).validate_json(path.read_text(encoding="utf-8"))
        return EvaluationPreset(
            name="Support routing comparison",
            examples=examples,
            variants=[
                EvaluationVariant(name=name.title(), forest_id=f"benchmark-{name}")
                for name in ("single", "sequential", "parallel")
            ],
        )

    def save(self, report: EvaluationReport) -> None:
        self.store.atomic_write(self.store.path("evaluations", report.id), report.model_dump())

    def get(self, identifier: str) -> EvaluationReport:
        if identifier in self.live:
            return self.live[identifier]
        return EvaluationReport.model_validate_json(
            self.store.path("evaluations", identifier).read_text(encoding="utf-8")
        )

    def recent(self) -> list[EvaluationReport]:
        reports = dict(self.live)
        paths = sorted(
            (self.store.root / "evaluations").glob("*.json"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )[:100]
        for path in paths:
            if path.stem not in reports:
                try:
                    reports[path.stem] = self.get(path.stem)
                except (OSError, ValueError):
                    continue
        return sorted(reports.values(), key=lambda r: r.created_at, reverse=True)[:100]

    def recover(self) -> None:
        for report in self.recent():
            if report.status in ("queued", "running"):
                report.status, report.error = "failed", "Server stopped before experiment finished"
                report.finished_at, report.current_execution_id = utc_now(), None
                self.save(report)

    def start(self, request: EvaluationRequest) -> EvaluationReport:
        if self.tasks:
            raise OverflowError("An experiment is already running. Wait or cancel it first.")
        if (
            request.options.provider == "jev"
            and not self.executions.settings.typesafe_api_key.get_secret_value()
        ):
            raise ProviderError("Set TYPESAFE_API_KEY in the backend .env to enable Jev")
        # Freeze all architectures before any request; edits during an experiment cannot change it.
        configs = {v.forest_id: self.store.forest(v.forest_id) for v in request.variants}
        if any(
            c.aggregation.method == "collect"
            or (c.aggregation.method == "weighted_mean" and c.aggregation.threshold is None)
            for c in configs.values()
        ):
            raise ProviderError(
                "Dataset scoring requires an output label. Choose priority, weighted_vote, "
                "or weighted_mean with a threshold."
            )
        request = request.model_copy(deep=True)
        report = EvaluationReport(
            id=str(uuid4()),
            name=request.name,
            provider=request.options.provider,
            variants=request.variants,
            options=request.options,
            repeats=request.repeats,
            total=len(request.examples) * len(request.variants) * request.repeats,
        )
        self.save(report)
        self.live[report.id] = report

        async def work() -> None:
            report.status = "running"
            try:
                # Interleave variants per input to reduce simple ordering effects.
                for repetition in range(request.repeats):
                    for example in request.examples:
                        for variant in request.variants:
                            options = request.options.model_copy(update={"mode": variant.mode})
                            run_request = StartExecution(
                                forest_id=variant.forest_id,
                                input=example.input,
                                options=options,
                                expected_label=example.expected_label,
                            )
                            # Execute the configuration frozen at experiment start.
                            while True:
                                try:
                                    run = self.executions.start(
                                        run_request, config=configs[variant.forest_id]
                                    )
                                    break
                                except OverflowError:
                                    await asyncio.sleep(0.1)
                            report.current_execution_id = run.id
                            self.save(report)
                            await asyncio.shield(self.executions.tasks[run.id])
                            report.rows.append(
                                EvaluationRow(
                                    variant=variant.name,
                                    example_id=example.id,
                                    repetition=repetition + 1,
                                    execution_id=run.id,
                                    expected_label=example.expected_label,
                                    actual_label=run.aggregate.label if run.aggregate else None,
                                    correct=run.correct,
                                    status=run.status,
                                    duration_ms=run.duration_ms,
                                    model_calls=run.model_calls,
                                    fallback_count=run.fallback_count,
                                    cost_usd=run.cost_usd,
                                    model=next((n.model for n in run.nodes if n.model), None),
                                    error=run.error
                                    or next((t.error for t in run.trees if t.error), None),
                                )
                            )
                            report.completed = len(report.rows)
                            report.current_execution_id = None
                            report.summaries = summarize(report)
                            self.save(report)
                report.status = "completed"
            except asyncio.CancelledError:
                report.status = "failed" if self.closing else "cancelled"
                report.error = (
                    "Server stopped before experiment finished"
                    if self.closing
                    else "Experiment cancelled; completed rows were retained."
                )
                if report.current_execution_id and not self.closing:
                    await self.executions.cancel(report.current_execution_id)
            except Exception:
                report.status, report.error = (
                    "failed",
                    "Experiment could not finish; inspect individual runs.",
                )
                if report.current_execution_id:
                    await self.executions.cancel(report.current_execution_id)
            finally:
                report.current_execution_id = None
                report.finished_at = utc_now()
                report.summaries = summarize(report)
                try:
                    self.save(report)
                except OSError:
                    report.status, report.error = (
                        "failed",
                        "Could not save experiment; check local storage.",
                    )
                self.tasks.pop(report.id, None)
                # Reports contain no inputs, but still bound the live cache.
                for old in list(self.live)[:-100]:
                    if old not in self.tasks:
                        self.live.pop(old, None)

        self.tasks[report.id] = asyncio.create_task(work())
        return report

    async def cancel(self, identifier: str) -> EvaluationReport:
        report = self.get(identifier)
        task = self.tasks.get(identifier)
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            if report.status in ("queued", "running"):
                report.status, report.finished_at = (
                    "failed" if self.closing else "cancelled",
                    utc_now(),
                )
                report.error = (
                    "Server stopped before experiment finished"
                    if self.closing
                    else "Experiment cancelled."
                )
                self.tasks.pop(identifier, None)
                self.save(report)
        return report

    async def close(self) -> None:
        self.closing = True
        for identifier in list(self.tasks):
            await self.cancel(identifier)
