"""Bounded, labeled experiments. Persisted reports deliberately omit case inputs."""

from typing import Literal, Self

from pydantic import Field, model_validator

from app.models.config import ExecutionOptions, Identifier, Model, Scalar
from app.models.execution import utc_now


class EvaluationCase(Model):
    id: str = Field(min_length=1, max_length=100)
    input: dict
    expected_label: Scalar


class EvaluationVariant(Model):
    name: str = Field(min_length=1, max_length=100)
    forest_id: Identifier
    mode: Literal["parallel", "sequential"] = "parallel"


class EvaluationRequest(Model):
    name: str = Field(default="Untitled experiment", min_length=1, max_length=100)
    variants: list[EvaluationVariant] = Field(min_length=1, max_length=4)
    examples: list[EvaluationCase] = Field(min_length=1, max_length=50)
    repeats: int = Field(default=1, ge=1, le=5)
    options: ExecutionOptions = Field(default_factory=ExecutionOptions)

    @model_validator(mode="after")
    def check_budget(self) -> Self:
        if len(self.examples) * len(self.variants) * self.repeats > 200:
            raise ValueError("An experiment may contain at most 200 executions")
        if len({v.name for v in self.variants}) != len(self.variants):
            raise ValueError("Variant names must be unique")
        if len({e.id for e in self.examples}) != len(self.examples):
            raise ValueError("Example IDs must be unique")
        return self


class EvaluationRow(Model):
    variant: str
    example_id: str
    repetition: int
    execution_id: str
    expected_label: Scalar
    actual_label: Scalar | None
    correct: bool | None
    status: str
    duration_ms: float | None
    model_calls: int
    fallback_count: int
    cost_usd: float | None
    model: str | None
    error: str | None


class EvaluationSummary(Model):
    variant: str
    samples: int
    accuracy: float | None
    mean_latency_ms: float | None
    p50_latency_ms: float | None
    p95_latency_ms: float | None
    mean_model_calls: float | None
    failures: int
    fallbacks: int
    total_cost_usd: float | None


class EvaluationReport(Model):
    id: str
    name: str
    provider: Literal["mock", "jev"]
    status: Literal["queued", "running", "completed", "failed", "cancelled"] = "queued"
    created_at: str = Field(default_factory=utc_now)
    finished_at: str | None = None
    variants: list[EvaluationVariant]
    options: ExecutionOptions
    repeats: int
    total: int
    completed: int = 0
    current_execution_id: str | None = None
    rows: list[EvaluationRow] = Field(default_factory=list)
    summaries: list[EvaluationSummary] = Field(default_factory=list)
    error: str | None = None
    criterion: str = "Exact output-label match; failed executions count as incorrect."


class EvaluationPreset(Model):
    name: str
    variants: list[EvaluationVariant]
    examples: list[EvaluationCase]
