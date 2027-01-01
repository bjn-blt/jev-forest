from datetime import UTC, datetime
from typing import Annotated, Literal, Self

from pydantic import Field, model_validator

from app.models.config import ExecutionOptions, ForestConfig, Model, Scalar


def utc_now() -> str:
    return datetime.now(UTC).isoformat()


def labels_equal(actual: Scalar | None, expected: Scalar | None) -> bool:
    """Compare labels without treating a boolean as the numeric label 0 or 1."""
    return isinstance(actual, bool) == isinstance(expected, bool) and actual == expected


class Answer(Model):
    type: Literal["choice", "score", "noul"]
    value: Scalar
    probabilities: dict[str, Annotated[float, Field(ge=0, le=1)]] = Field(default_factory=dict)
    confidence: float | None = Field(default=None, ge=0, le=1)
    yes_probability: float | None = Field(default=None, ge=0, le=1)
    legend: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_distribution(self) -> Self:
        if not self.probabilities or abs(sum(self.probabilities.values()) - 1) > 0.01:
            raise ValueError("Answer probabilities must sum to approximately one")
        if self.type == "noul":
            if self.confidence is not None or self.yes_probability is None:
                raise ValueError("Noul requires yes_probability and no confidence")
        elif self.confidence is None or self.yes_probability is not None:
            raise ValueError("Choice/Score require confidence and no yes_probability")
        return self


class ProviderResult(Model):
    answers: dict[str, Answer]
    model: str
    input_tokens: int | None = Field(default=None, ge=0)
    output_tokens: int | None = Field(default=None, ge=0)
    cost_usd: float | None = Field(default=None, ge=0)


class NodeTrace(Model):
    tree_id: str
    node_id: str
    status: Literal["pending", "running", "completed", "failed", "cancelled", "skipped"] = "pending"
    order: int | None = None
    started_ms: float | None = None
    latency_ms: float | None = None
    model: str | None = None
    answers: dict[str, Answer] = Field(default_factory=dict)
    input_state: dict | None = None
    selected_target: str | None = None
    branch: str | None = None
    branch_index: int | None = None
    error: str | None = None
    fallback: bool = False
    attempts: int = 0
    input_tokens: int | None = None
    output_tokens: int | None = None
    cost_usd: float | None = None


class TreeResult(Model):
    tree_id: str
    status: Literal["completed", "failed", "cancelled"]
    output: Scalar | None = None
    path: list[str] = Field(default_factory=list)
    error: str | None = None


class AggregateResult(Model):
    method: str
    value: Scalar | dict | None = None
    label: Scalar | None = None
    individual: dict[str, Scalar] = Field(default_factory=dict)
    missing: list[str] = Field(default_factory=list)
    conflicts: bool = False
    explanation: str = ""


class Execution(Model):
    id: str
    forest_id: str
    forest_name: str
    config: ForestConfig
    options: ExecutionOptions
    status: Literal["queued", "running", "completed", "failed", "cancelled"] = "queued"
    created_at: str = Field(default_factory=utc_now)
    finished_at: str | None = None
    duration_ms: float | None = None
    model_calls: int = 0
    decisions_evaluated: int = 0
    peak_concurrency: int = 0
    fallback_count: int = 0
    input_tokens: int | None = None
    output_tokens: int | None = None
    cost_usd: float | None = None
    expected_label: Scalar | None = None
    input_data: dict | None = None
    correct: bool | None = None
    nodes: list[NodeTrace] = Field(default_factory=list)
    trees: list[TreeResult] = Field(default_factory=list)
    aggregate: AggregateResult | None = None
    error: str | None = None
    inputs_retained: bool = False


class ExecutionSummary(Model):
    id: str
    forest_id: str
    forest_name: str
    provider: str
    mode: str
    status: str
    created_at: str
    duration_ms: float | None
    model_calls: int
    decisions_evaluated: int
    fallback_count: int
    correct: bool | None
    label: Scalar | None

    @classmethod
    def from_execution(cls, run: Execution) -> "ExecutionSummary":
        return cls(
            **{
                k: getattr(run, k)
                for k in (
                    "id",
                    "forest_id",
                    "forest_name",
                    "status",
                    "created_at",
                    "duration_ms",
                    "model_calls",
                    "decisions_evaluated",
                    "fallback_count",
                    "correct",
                )
            },
            provider=run.options.provider,
            mode=run.options.mode,
            label=run.aggregate.label if run.aggregate else None,
        )
