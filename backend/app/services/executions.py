import asyncio
from collections import OrderedDict

from app.core.errors import ProviderError
from app.core.settings import Settings
from app.engine.forest import SERVER_INTERRUPTED, USER_CANCELLED, ForestEngine
from app.models.config import ForestConfig, StartExecution
from app.models.execution import Execution, ExecutionSummary
from app.providers.jev import JevProvider
from app.providers.mock import MockProvider
from app.services.storage import LocalStore


class ExecutionService:
    def __init__(self, settings: Settings, store: LocalStore):
        self.settings, self.store = settings, store
        self.engine = ForestEngine()
        self.tasks: dict[str, asyncio.Task] = {}
        self.live: OrderedDict[str, Execution] = OrderedDict()
        self._cancel_requested: set[str] = set()
        self.jev: JevProvider | None = None
        self.provider_slots = asyncio.Semaphore(settings.provider_concurrency)

    def start(self, request: StartExecution, *, config: ForestConfig | None = None) -> Execution:
        if len(self.tasks) >= self.settings.max_active_runs:
            raise OverflowError("Too many active executions; retry after a run finishes")
        config = config if config is not None else self.store.forest(request.forest_id)
        if config.id != request.forest_id:
            raise ValueError("Execution configuration and forest IDs must match")
        # A caller editing its request/config later must not change a queued or active run.
        request, config = request.model_copy(deep=True), config.model_copy(deep=True)
        if request.options.provider == "jev":
            if not self.settings.typesafe_api_key.get_secret_value():
                raise ProviderError("Set TYPESAFE_API_KEY in the backend .env to enable Jev")
            if self.jev is None:
                try:
                    self.jev = JevProvider(self.settings)
                except Exception:
                    raise ProviderError("Backend Jev credentials or settings are invalid") from None
            provider = self.jev
        else:
            provider = MockProvider(request.options)

        slots = self.provider_slots

        class BoundedProvider:
            async def evaluate(self, questions, state, on_attempt):
                async with slots:
                    return await provider.evaluate(questions, state, on_attempt)

        run = self.engine.create(config, request)
        run.inputs_retained = True  # Live process memory only, unless configured otherwise.
        self.store.save_run(run, self.settings.persist_inputs)
        self.live[run.id] = run

        async def work() -> None:
            try:
                await self.engine.execute(
                    run,
                    request.input,
                    BoundedProvider(),
                    lambda event: self.store.append_trace(run.id, event),
                    cancel_requested=lambda: run.id in self._cancel_requested,
                )
            except Exception:
                self.engine.finalize(
                    run, error="Execution could not be recorded; check local storage"
                )
            finally:
                self._save_terminal(run)
                self._release(run.id)

        self.tasks[run.id] = asyncio.create_task(work())
        return run

    def get(self, identifier: str) -> Execution:
        return self.live.get(identifier) or self.store.run(identifier)

    def _release(self, identifier: str) -> None:
        self.tasks.pop(identifier, None)
        self._cancel_requested.discard(identifier)
        # Bound memory retention of live input. Older snapshots remain redacted on disk.
        completed = [key for key in self.live if key not in self.tasks]
        for key in completed[:-30]:
            self.live.pop(key, None)

    def _save_terminal(self, run: Execution) -> None:
        try:
            self.store.save_run(run, self.settings.persist_inputs)
        except OSError:
            self.engine.finalize(run, error="Unable to persist execution; check local storage")

    def _finish_unstarted(self, run: Execution, *, cancelled: bool) -> None:
        self.engine.finalize(
            run, error=USER_CANCELLED if cancelled else SERVER_INTERRUPTED, cancelled=cancelled
        )
        try:
            self.store.append_trace(
                run.id,
                {
                    "execution_id": run.id,
                    "event": "execution_finished",
                    "status": run.status,
                    "elapsed_ms": run.duration_ms,
                    "node": None,
                },
            )
        except OSError:
            self.engine.finalize(run, error="Execution could not be recorded; check local storage")
        self._save_terminal(run)
        self._release(run.id)

    async def cancel(self, identifier: str) -> Execution:
        """Idempotently stop an active run and return its persisted final state."""
        run = self.get(identifier)
        task = self.tasks.get(identifier)
        if task is None or run.status not in ("queued", "running"):
            return run
        self._cancel_requested.add(identifier)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        # A Task cancelled before its first turn never enters work() or its finally block.
        if run.status in ("queued", "running"):
            self._finish_unstarted(run, cancelled=True)
        return run

    def recent(self) -> list[ExecutionSummary]:
        merged = {r.id: r for r in self.store.recent()}
        merged.update(self.live)
        runs = sorted(merged.values(), key=lambda r: r.created_at, reverse=True)
        return [ExecutionSummary.from_execution(r) for r in runs[:1000]]

    def recover(self) -> None:
        for run in self.store.recent():
            if run.status in ("queued", "running"):
                self.engine.finalize(run, error="Server stopped before execution finished")
                self.store.append_trace(
                    run.id,
                    {
                        "execution_id": run.id,
                        "event": "execution_finished",
                        "status": run.status,
                        "elapsed_ms": run.duration_ms,
                        "node": None,
                    },
                )
                self.store.save_run(run, self.settings.persist_inputs)

    async def close(self) -> None:
        tasks = list(self.tasks.items())
        for _, task in tasks:
            task.cancel()
        await asyncio.gather(*(task for _, task in tasks), return_exceptions=True)
        for identifier, _ in tasks:
            run = self.live.get(identifier)
            if run is not None and run.status in ("queued", "running"):
                self._finish_unstarted(run, cancelled=False)
        if self.jev:
            await self.jev.close()
