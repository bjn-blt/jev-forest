from pydantic import Field

from app.models.config import Model


class ErrorDetail(Model):
    code: str
    message: str
    issues: list[dict] = Field(default_factory=list)


class ErrorResponse(Model):
    error: ErrorDetail


class Health(Model):
    service: str = "jev-forest"
    status: str = "ok"
    version: str = "0.1.0"
    jev_available: bool
    model: str
    persist_inputs: bool


class ForestSummary(Model):
    id: str
    name: str
    description: str
    tree_count: int
    node_count: int


class ValidationResult(Model):
    valid: bool = True
    tree_count: int
    node_count: int
