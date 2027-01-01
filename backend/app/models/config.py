"""Declarative, non-executable forest schema and graph invariants."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Identifier = Annotated[str, Field(pattern=r"^[a-zA-Z][a-zA-Z0-9_-]{0,63}$")]
Scalar = str | float | bool


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Question(Model):
    id: Identifier
    type: Literal["choice", "score", "noul"]
    instructions: str = Field(min_length=1, max_length=8000)
    criteria: dict[str, str | None] | list[str] | None = None

    @model_validator(mode="after")
    def check_criteria(self) -> Self:
        if self.type == "choice":
            if not isinstance(self.criteria, dict) or not 2 <= len(self.criteria) <= 20:
                raise ValueError("Choice requires 2–20 named options")
            if any(not k or len(k) > 100 for k in self.criteria):
                raise ValueError("Choice option names must contain 1–100 characters")
        if self.type == "score" and (
            not isinstance(self.criteria, list) or not 2 <= len(self.criteria) <= 10
        ):
            raise ValueError("Score requires 2–10 ordered level descriptions")
        if self.type == "noul" and self.criteria is not None:
            raise ValueError("V1 Noul uses instructions only; criteria must be null")
        if self.criteria and any(
            len(v or "") > 4000
            for v in (self.criteria.values() if isinstance(self.criteria, dict) else self.criteria)
        ):
            raise ValueError("Criterion descriptions must be at most 4000 characters")
        return self


class Condition(Model):
    question: Identifier
    field: Literal["value", "confidence", "yes_probability"] = "value"
    operator: Literal["eq", "ne", "gt", "gte", "lt", "lte"] = "eq"
    value: Scalar


class Branch(Model):
    target: Identifier
    when: Condition
    label: str = Field(default="", max_length=100)


class Position(Model):
    x: float
    y: float


class DecisionNode(Model):
    id: Identifier
    name: str = Field(min_length=1, max_length=100)
    kind: Literal["decision", "terminal"] = "decision"
    questions: list[Question] = Field(default_factory=list, max_length=20)
    branches: list[Branch] = Field(default_factory=list, max_length=30)
    default_target: Identifier | None = None
    error_target: Identifier | None = None
    output: Scalar | None = None
    input_keys: list[str] | None = Field(default=None, max_length=40)
    position: Position | None = None

    @model_validator(mode="after")
    def check_node(self) -> Self:
        if self.kind == "terminal":
            if self.output is None or self.questions or self.targets:
                raise ValueError("Terminal needs an output, with no questions or outgoing edges")
            return self
        if not self.questions or self.default_target is None or self.output is not None:
            raise ValueError(
                "Decision needs questions and a default_target, with no terminal output"
            )
        questions = {q.id: q for q in self.questions}
        if len(questions) != len(self.questions):
            raise ValueError("Question IDs must be unique within each node")
        for branch in self.branches:
            c = branch.when
            if c.question not in questions:
                raise ValueError(f"Unknown routing question: {c.question}")
            q = questions[c.question]
            if c.field == "confidence" and q.type == "noul":
                raise ValueError("Noul has yes_probability, not confidence")
            if c.field == "yes_probability" and q.type != "noul":
                raise ValueError("yes_probability is only valid for Noul")
            numeric = c.field != "value" or q.type != "choice"
            if numeric and (not isinstance(c.value, (int, float)) or isinstance(c.value, bool)):
                raise ValueError("Numeric routing requires a number")
            if not numeric and (c.operator not in ("eq", "ne") or c.value not in q.criteria):
                raise ValueError("Choice routing requires eq/ne and a known option")
        return self

    @property
    def targets(self) -> list[str]:
        return [b.target for b in self.branches] + [
            t for t in (self.default_target, self.error_target) if t is not None
        ]


class DecisionTree(Model):
    id: Identifier
    name: str = Field(min_length=1, max_length=100)
    root: Identifier
    nodes: list[DecisionNode] = Field(min_length=1, max_length=100)
    weight: float = Field(default=1, gt=0, le=100)

    @model_validator(mode="after")
    def validate_graph(self) -> Self:
        nodes = {n.id: n for n in self.nodes}
        if len(nodes) != len(self.nodes):
            raise ValueError("Node IDs must be unique within a tree")
        if self.root not in nodes:
            raise ValueError("Root must reference an existing node")
        for n in self.nodes:
            if any(t not in nodes for t in n.targets):
                raise ValueError(f"Node {n.id} references a missing target")
        visited: set[str] = set()
        active: set[str] = set()

        def visit(node_id: str) -> None:
            if node_id in active:
                raise ValueError("Cycles are not allowed")
            if node_id in visited:
                return
            active.add(node_id)
            for target in nodes[node_id].targets:
                visit(target)
            active.remove(node_id)
            visited.add(node_id)

        visit(self.root)
        if len(visited) != len(nodes):
            raise ValueError("Unreachable nodes are not allowed")
        return self


class Aggregation(Model):
    method: Literal["collect", "priority", "weighted_vote", "weighted_mean"] = "collect"
    priority: list[str] = Field(default_factory=list, max_length=50)
    threshold: float | None = None
    above_label: str = Field(default="promising", max_length=100)
    below_label: str = Field(default="review", max_length=100)


class ForestConfig(Model):
    version: Literal[1] = 1
    id: Identifier
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=2000)
    trees: list[DecisionTree] = Field(min_length=1, max_length=12)
    aggregation: Aggregation = Field(default_factory=Aggregation)
    sample_input: dict = Field(default_factory=dict)

    @field_validator("id")
    @classmethod
    def portable_filename(cls, value: str) -> str:
        reserved = {
            "CON",
            "PRN",
            "AUX",
            "NUL",
            *[f"COM{i}" for i in range(10)],
            *[f"LPT{i}" for i in range(10)],
        }
        if value.upper() in reserved:
            raise ValueError("Reserved filename")
        return value

    @model_validator(mode="after")
    def validate_forest(self) -> Self:
        if len({t.id for t in self.trees}) != len(self.trees):
            raise ValueError("Tree IDs must be unique")
        if sum(len(t.nodes) for t in self.trees) > 300:
            raise ValueError("At most 300 nodes per forest")
        outputs = [n.output for t in self.trees for n in t.nodes if n.kind == "terminal"]
        if self.aggregation.method == "weighted_vote" and len({type(v) for v in outputs}) > 1:
            raise ValueError("Weighted votes require outputs with the same scalar type")
        if self.aggregation.method == "weighted_mean" and any(
            not isinstance(v, (int, float)) or isinstance(v, bool) for v in outputs
        ):
            raise ValueError("Weighted mean requires numeric terminal outputs on a shared scale")
        if self.aggregation.method == "priority" and (
            not self.aggregation.priority
            or any(v not in self.aggregation.priority for v in outputs)
        ):
            raise ValueError("Priority must list every possible terminal output")
        return self


class ExecutionOptions(Model):
    provider: Literal["mock", "jev"] = "mock"
    mode: Literal["parallel", "sequential"] = "parallel"
    max_concurrency: int = Field(default=4, ge=1, le=8)
    max_depth: int = Field(default=30, ge=1, le=100)
    max_model_calls: int = Field(default=50, ge=1, le=200)
    max_runtime_seconds: float = Field(default=60, ge=0.05, le=120)
    mock_scenario: Literal["auto", "uncertain", "error", "slow"] = "auto"
    mock_latency_ms: int = Field(default=180, ge=0, le=2000)


class StartExecution(Model):
    forest_id: Identifier
    input: dict
    options: ExecutionOptions = Field(default_factory=ExecutionOptions)
    expected_label: Scalar | None = None
