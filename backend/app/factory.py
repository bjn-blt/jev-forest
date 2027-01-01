from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api.boundary import ORIGINS, LocalBoundary
from app.api.contracts import ErrorResponse, ForestSummary, Health, ValidationResult
from app.api.static import FrontendStaticFiles
from app.core.errors import ProviderError
from app.core.settings import Settings
from app.models.config import ExecutionOptions, ForestConfig, Model, Scalar, StartExecution
from app.models.evaluation import EvaluationPreset, EvaluationReport, EvaluationRequest
from app.models.execution import Execution, ExecutionSummary
from app.services.evaluations import EvaluationService
from app.services.executions import ExecutionService
from app.services.metrics import Metrics, metrics
from app.services.storage import LocalStore


class ReplayRequest(Model):
    input: dict
    options: ExecutionOptions | None = None
    expected_label: Scalar | None = None


def create_app(
    settings: Settings | None = None,
    store: LocalStore | None = None,
    origins: list[str] | None = None,
) -> FastAPI:
    settings = settings or Settings()
    store = store or LocalStore(settings.data_dir, settings.examples_dir)
    service = ExecutionService(settings, store)
    evaluations = EvaluationService(service, store)

    @asynccontextmanager
    async def lifespan(_app):
        service.recover()
        evaluations.recover()
        yield
        await evaluations.close()
        await service.close()

    app = FastAPI(
        title="Jev Forest API",
        version="0.1.0",
        lifespan=lifespan,
        description="Local research engine. Independent project; not affiliated with TypeSafe AI.",
        responses={
            400: {"model": ErrorResponse},
            404: {"model": ErrorResponse},
            422: {"model": ErrorResponse},
            429: {"model": ErrorResponse},
        },
    )
    app.state.executions = service
    allowed_origins = (
        (ORIGINS + ([settings.frontend_origin] if settings.frontend_origin else []))
        if origins is None
        else origins
    )
    app.add_middleware(LocalBoundary, origins=allowed_origins)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_methods=["GET", "POST", "PUT"],
        allow_headers=["Content-Type"],
    )
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    )

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, exc: RequestValidationError):
        issues = [{"path": ".".join(map(str, e["loc"])), "message": e["msg"]} for e in exc.errors()]
        return JSONResponse(
            {"error": {"code": "validation_error", "message": "Invalid request", "issues": issues}},
            status_code=422,
        )

    @app.exception_handler(HTTPException)
    async def http_error(_request: Request, exc: HTTPException):
        return JSONResponse(
            {"error": {"code": f"http_{exc.status_code}", "message": str(exc.detail)}},
            status_code=exc.status_code,
            headers=exc.headers,
        )

    @app.exception_handler(FileNotFoundError)
    async def not_found(_request: Request, _exc: FileNotFoundError):
        return JSONResponse(
            {"error": {"code": "not_found", "message": "Resource not found"}}, status_code=404
        )

    @app.exception_handler(ValueError)
    async def invalid(_request: Request, exc: ValueError):
        message = (
            "Stored configuration is invalid"
            if isinstance(exc, ValidationError)
            else "Invalid identifier"
        )
        return JSONResponse(
            {"error": {"code": "invalid_resource", "message": message}}, status_code=400
        )

    @app.exception_handler(OSError)
    async def storage_error(_request: Request, _exc: OSError):
        return JSONResponse(
            {"error": {"code": "storage_error", "message": "Local storage is unavailable"}},
            status_code=503,
        )

    @app.get("/api/health", response_model=Health)
    async def health():
        return Health(
            jev_available=bool(settings.typesafe_api_key.get_secret_value()),
            model=settings.model,
            persist_inputs=settings.persist_inputs,
        )

    @app.get("/api/forests", response_model=list[ForestSummary])
    async def list_forests():
        return [
            ForestSummary(
                id=c.id,
                name=c.name,
                description=c.description,
                tree_count=len(c.trees),
                node_count=sum(len(t.nodes) for t in c.trees),
            )
            for c in store.forests()
        ]

    @app.post("/api/forests/validate", response_model=ValidationResult)
    async def validate_forest(config: ForestConfig):
        return ValidationResult(
            tree_count=len(config.trees), node_count=sum(len(t.nodes) for t in config.trees)
        )

    @app.get("/api/forests/{forest_id}", response_model=ForestConfig)
    async def get_forest(forest_id: str):
        return store.forest(forest_id)

    @app.put("/api/forests/{forest_id}", response_model=ForestConfig)
    async def save_forest(forest_id: str, config: ForestConfig):
        if config.id != forest_id:
            raise HTTPException(400, "URL and configuration IDs must match")
        store.save_forest(config)
        return config

    @app.post("/api/executions", response_model=Execution, status_code=202)
    async def start_execution(request: StartExecution):
        try:
            return service.start(request)
        except OverflowError as exc:
            raise HTTPException(429, str(exc), headers={"Retry-After": "2"}) from None
        except ProviderError as exc:
            raise HTTPException(400, str(exc)) from None

    @app.get("/api/executions", response_model=list[ExecutionSummary])
    async def list_executions():
        return service.recent()

    @app.get("/api/executions/{execution_id}", response_model=Execution)
    async def get_execution(execution_id: str):
        return service.get(execution_id)

    @app.get("/api/executions/{execution_id}/trace", response_model=list[dict])
    async def get_trace(execution_id: str):
        service.get(execution_id)
        return store.trace(execution_id)

    @app.post("/api/executions/{execution_id}/cancel", response_model=Execution)
    async def cancel_execution(execution_id: str):
        return await service.cancel(execution_id)

    @app.post("/api/executions/{execution_id}/replay", response_model=Execution, status_code=202)
    async def replay_execution(execution_id: str, request: ReplayRequest):
        source = service.get(execution_id)
        try:
            return service.start(
                StartExecution(
                    forest_id=source.forest_id,
                    input=request.input,
                    options=request.options or source.options,
                    expected_label=request.expected_label,
                ),
                config=source.config,
            )
        except OverflowError as exc:
            raise HTTPException(429, str(exc), headers={"Retry-After": "2"}) from None
        except ProviderError as exc:
            raise HTTPException(400, str(exc)) from None

    @app.get("/api/evaluations/preset", response_model=EvaluationPreset)
    async def evaluation_preset():
        return evaluations.preset()

    @app.get("/api/evaluations", response_model=list[EvaluationReport])
    async def list_evaluations():
        return evaluations.recent()

    @app.post("/api/evaluations", response_model=EvaluationReport, status_code=202)
    async def start_evaluation(request: EvaluationRequest):
        try:
            return evaluations.start(request)
        except OverflowError as exc:
            raise HTTPException(429, str(exc), headers={"Retry-After": "2"}) from None
        except ProviderError as exc:
            raise HTTPException(400, str(exc)) from None

    @app.get("/api/evaluations/{evaluation_id}", response_model=EvaluationReport)
    async def get_evaluation(evaluation_id: str):
        return evaluations.get(evaluation_id)

    @app.post("/api/evaluations/{evaluation_id}/cancel", response_model=EvaluationReport)
    async def cancel_evaluation(evaluation_id: str):
        return await evaluations.cancel(evaluation_id)

    @app.get("/api/metrics", response_model=Metrics)
    async def evaluation_metrics():
        return metrics(service.recent())

    # The API and documentation routes must win over the frontend's root mount.
    if settings.frontend_dir is not None:
        app.mount("/", FrontendStaticFiles(directory=settings.frontend_dir, html=True))
    return app
