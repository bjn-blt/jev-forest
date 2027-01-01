"""Project-local atomic JSON snapshots and append-only, input-redacted JSONL traces."""

import json
import re
from pathlib import Path
from uuid import uuid4

from app.core.settings import PROJECT_ROOT
from app.models.config import ForestConfig
from app.models.execution import Execution


class LocalStore:
    def __init__(self, root: Path, examples: Path = PROJECT_ROOT / "examples"):
        self.root, self.examples = root.resolve(), examples.resolve()
        for name in ("forests", "runs", "traces", "evaluations"):
            (self.root / name).mkdir(parents=True, exist_ok=True)

    def path(self, directory: str, identifier: str, suffix: str = ".json") -> Path:
        if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}", identifier):
            raise ValueError("Invalid storage identifier")
        path = (self.root / directory / f"{identifier}{suffix}").resolve()
        if not path.is_relative_to(self.root):
            raise ValueError("Storage path escapes the approved directory")
        return path

    @staticmethod
    def atomic_write(path: Path, data: dict) -> None:
        temporary = path.with_suffix(f".{uuid4().hex}.tmp")
        try:
            temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)

    def forests(self) -> list[ForestConfig]:
        by_id: dict[str, ForestConfig] = {}
        for directory in (self.examples, self.root / "forests"):
            for path in sorted(directory.glob("*.json")):
                if not path.resolve().is_relative_to(directory.resolve()):
                    continue
                try:
                    forest = ForestConfig.model_validate_json(path.read_text(encoding="utf-8"))
                except (ValueError, OSError):
                    continue  # A broken manually edited file must not break the entire listing.
                by_id[forest.id] = forest
        return list(by_id.values())

    def forest(self, identifier: str) -> ForestConfig:
        local = self.path("forests", identifier)
        path = local if local.exists() else (self.examples / f"{identifier}.json").resolve()
        if not path.is_relative_to(self.root) and not path.is_relative_to(self.examples):
            raise ValueError("Invalid forest path")
        if not path.exists() and identifier in {
            "benchmark-single",
            "benchmark-sequential",
            "benchmark-parallel",
        }:
            path = (
                self.examples / "benchmarks" / f"{identifier.removeprefix('benchmark-')}.json"
            ).resolve()
            if not path.is_relative_to(self.examples):
                raise ValueError("Invalid benchmark path")
        return ForestConfig.model_validate_json(path.read_text(encoding="utf-8"))

    def save_forest(self, config: ForestConfig) -> None:
        self.atomic_write(self.path("forests", config.id), config.model_dump())

    def save_run(self, run: Execution, persist_inputs: bool) -> None:
        snapshot = run.model_copy(deep=True)
        snapshot.inputs_retained = persist_inputs
        if not persist_inputs:
            snapshot.input_data = None
            for node in snapshot.nodes:
                node.input_state = None
        self.atomic_write(self.path("runs", run.id), snapshot.model_dump())

    def run(self, identifier: str) -> Execution:
        return Execution.model_validate_json(
            self.path("runs", identifier).read_text(encoding="utf-8")
        )

    def recent(self, limit: int = 1000) -> list[Execution]:
        paths = sorted(
            (self.root / "runs").glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True
        )
        runs = []
        for path in paths[:limit]:
            try:
                runs.append(self.run(path.stem))
            except (ValueError, OSError):
                continue
        return runs

    def append_trace(self, identifier: str, event: dict) -> None:
        with self.path("traces", identifier, ".jsonl").open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(event, ensure_ascii=False) + "\n")

    def trace(self, identifier: str) -> list[dict]:
        path = self.path("traces", identifier, ".jsonl")
        if not path.exists():
            return []
        # An interrupted final write is skipped; preceding events are still useful.
        events = []
        for line in path.read_text(encoding="utf-8").splitlines():
            try:
                events.append(json.loads(line))
            except ValueError:
                continue
        return events
