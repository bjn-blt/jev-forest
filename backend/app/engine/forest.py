"""Bounded asynchronous DAG traversal with explicit first-match branch semantics."""

import asyncio
import operator
import time
from collections.abc import Callable
from uuid import uuid4

from app.core.errors import ExecutionLimitError, ProviderError
from app.engine.aggregator import DecisionAggregator
from app.models.config import Condition, DecisionTree, ForestConfig, StartExecution
from app.models.execution import Answer, Execution, NodeTrace, TreeResult, labels_equal, utc_now
from app.providers.base import Provider

OPS = {
    "eq": operator.eq,
    "ne": operator.ne,
    "gt": operator.gt,
    "gte": operator.ge,
    "lt": operator.lt,
    "lte": operator.le,
}

USER_CANCELLED = "Execution cancelled by user"
SERVER_INTERRUPTED = "Execution interrupted by server shutdown"


def matches(condition: Condition, answers: dict[str, Answer]) -> bool:
    value = getattr(answers[condition.question], condition.field)
    return value is not None and OPS[condition.operator](value, condition.value)


class ForestEngine:
    def create(self, config: ForestConfig, request: StartExecution) -> Execution:
        return Execution(
            id=str(uuid4()),
            forest_id=config.id,
            forest_name=config.name,
            config=config,
            options=request.options,
            expected_label=request.expected_label,
            input_data=request.input,
            nodes=[NodeTrace(tree_id=t.id, node_id=n.id) for t in config.trees for n in t.nodes],
        )

    @staticmethod
    def finalize(
        run: Execution,
        *,
        error: str | None = None,
        cancelled: bool = False,
        duration_ms: float | None = None,
    ) -> None:
        """Finish every state, including runs interrupted before their task could start."""
        if error is not None:
            run.error = error
        existing = {t.tree_id for t in run.trees}
        for tree in run.config.trees:
            if tree.id not in existing:
                path = sorted(
                    (n for n in run.nodes if n.tree_id == tree.id and n.order is not None),
                    key=lambda n: n.order,
                )
                run.trees.append(
                    TreeResult(
                        tree_id=tree.id,
                        status="cancelled" if cancelled else "failed",
                        path=[n.node_id for n in path],
                        error=run.error,
                    )
                )
        for trace in run.nodes:
            if trace.status == "pending":
                trace.status = "skipped"
            elif trace.status == "running":
                trace.status = "cancelled" if cancelled else "failed"
                trace.error = run.error
                if duration_ms is not None and trace.started_ms is not None:
                    trace.latency_ms = round(max(0, duration_ms - trace.started_ms), 3)
        tree_order = {tree.id: i for i, tree in enumerate(run.config.trees)}
        run.trees.sort(key=lambda tree: tree_order[tree.tree_id])
        run.aggregate = DecisionAggregator.aggregate(run.config, run.trees)
        run.status = (
            "cancelled"
            if cancelled
            else ("failed" if run.error or run.aggregate.missing else "completed")
        )
        run.correct = (
            run.status == "completed" and labels_equal(run.aggregate.label, run.expected_label)
            if run.expected_label is not None and not cancelled
            else None
        )
        evaluated = [node for node in run.nodes if node.attempts]
        for field in ("input_tokens", "output_tokens", "cost_usd"):
            values = [getattr(node, field) for node in evaluated]
            # Unknown usage remains unknown; never report a partial total as complete.
            setattr(
                run,
                field,
                sum(values) if values and all(value is not None for value in values) else None,
            )
        if duration_ms is not None:
            run.duration_ms = duration_ms
        elif run.duration_ms is None:
            # Recovery cannot infer downtime or claim it was spent executing.
            run.duration_ms = max(
                ((node.started_ms or 0) + (node.latency_ms or 0) for node in run.nodes),
                default=0,
            )
        run.finished_at = utc_now()

    async def execute(
        self,
        run: Execution,
        input_data: dict,
        provider: Provider,
        trace_event: Callable[[dict], None] = lambda _event: None,
        *,
        cancel_requested: Callable[[], bool] = lambda: False,
    ) -> Execution:
        started = time.perf_counter()
        run.status = "running"
        sem = asyncio.Semaphore(run.options.max_concurrency)
        active, order = 0, 0
        traces = {(n.tree_id, n.node_id): n for n in run.nodes}
        deadline = asyncio.timeout(run.options.max_runtime_seconds)

        def elapsed() -> float:
            return round((time.perf_counter() - started) * 1000, 3)

        def interruption_reason() -> str:
            if cancel_requested():
                return USER_CANCELLED
            return "Maximum execution runtime reached" if deadline.expired() else SERVER_INTERRUPTED

        def emit(event: str, trace: NodeTrace | None = None) -> None:
            trace_event(
                {
                    "execution_id": run.id,
                    "event": event,
                    "status": run.status,
                    "elapsed_ms": elapsed(),
                    "node": trace.model_dump(exclude={"input_state"}) if trace else None,
                }
            )

        async def traverse(tree: DecisionTree) -> TreeResult:
            nonlocal active, order
            by_id = {n.id: n for n in tree.nodes}
            current: str | None = tree.root
            path: list[str] = []
            history: dict = {}
            try:
                while current is not None:
                    if len(path) >= run.options.max_depth:
                        raise ExecutionLimitError("Maximum execution depth reached")
                    node, trace = by_id[current], traces[tree.id, current]
                    path.append(current)
                    if node.kind == "terminal":
                        order += 1
                        trace.order, trace.status = order, "completed"
                        trace.started_ms, trace.latency_ms = elapsed(), 0
                        emit("node_completed", trace)
                        return TreeResult(
                            tree_id=tree.id, status="completed", output=node.output, path=path
                        )
                    async with sem:
                        order += 1
                        trace.order, trace.status, trace.started_ms = order, "running", elapsed()
                        trace.input_state = {
                            "input": input_data
                            if node.input_keys is None
                            else {k: input_data[k] for k in node.input_keys if k in input_data},
                            "decisions": history.copy(),
                        }
                        node_started = time.perf_counter()
                        active += 1
                        run.peak_concurrency = max(active, run.peak_concurrency)

                        def attempt(current_trace: NodeTrace = trace) -> None:
                            if run.model_calls >= run.options.max_model_calls:
                                raise ExecutionLimitError("Maximum model call budget reached")
                            run.model_calls += 1
                            current_trace.attempts += 1

                        try:
                            emit("node_started", trace)
                            result = await provider.evaluate(
                                node.questions, trace.input_state, attempt
                            )
                            trace.answers, trace.model = result.answers, result.model
                            trace.input_tokens, trace.output_tokens = (
                                result.input_tokens,
                                result.output_tokens,
                            )
                            trace.cost_usd = result.cost_usd
                            run.decisions_evaluated += len(result.answers)
                            history[node.id] = {
                                k: a.model_dump() for k, a in result.answers.items()
                            }
                            selected = next(
                                (b for b in node.branches if matches(b.when, result.answers)), None
                            )
                            current = selected.target if selected else node.default_target
                            trace.branch = (
                                (selected.label or "condition") if selected else "default"
                            )
                            trace.branch_index = node.branches.index(selected) if selected else None
                            trace.selected_target, trace.status = current, "completed"
                        except ProviderError as exc:
                            trace.error, trace.status = str(exc), "failed"
                            if node.error_target is None:
                                raise
                            trace.fallback = True
                            run.fallback_count += 1
                            current = trace.selected_target = node.error_target
                            trace.branch = "error fallback"
                            history[node.id] = {"error": trace.error}
                        except ExecutionLimitError as exc:
                            trace.error, trace.status = str(exc), "failed"
                            raise
                        except asyncio.CancelledError:
                            trace.error = interruption_reason()
                            trace.status = "cancelled" if cancel_requested() else "failed"
                            raise
                        except Exception:
                            trace.error, trace.status = (
                                "Internal provider execution failure",
                                "failed",
                            )
                            raise
                        finally:
                            active -= 1
                            trace.latency_ms = round((time.perf_counter() - node_started) * 1000, 3)
                            emit("node_finished", trace)
                raise ProviderError("Decision path did not reach a terminal")
            except (ProviderError, ExecutionLimitError) as exc:
                return TreeResult(tree_id=tree.id, status="failed", path=path, error=str(exc))
            except asyncio.CancelledError:
                run.trees.append(
                    TreeResult(
                        tree_id=tree.id,
                        status="cancelled" if cancel_requested() else "failed",
                        path=path,
                        error=interruption_reason(),
                    )
                )
                raise

        async def collect_tree(tree: DecisionTree) -> None:
            run.trees.append(await traverse(tree))

        cancelled = False
        try:
            emit("execution_started")
            async with deadline:
                if run.options.mode == "parallel":
                    async with asyncio.TaskGroup() as group:
                        for tree in run.config.trees:
                            group.create_task(collect_tree(tree))
                else:
                    for tree in run.config.trees:
                        await collect_tree(tree)
        except TimeoutError:
            run.error = "Maximum execution runtime reached"
        except asyncio.CancelledError:
            cancelled = cancel_requested()
            run.error = interruption_reason()
        except Exception:
            # Do not leak unexpected provider responses or raw input through an exception.
            run.error = "Internal execution failure; inspect the safe node trace"
        finally:
            self.finalize(run, cancelled=cancelled, duration_ms=elapsed())
            emit("execution_finished")
        return run
