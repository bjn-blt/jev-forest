"""Desktop-owned loopback API/static server with a small, secret-free control protocol."""

import argparse
import asyncio
import ctypes
import json
import logging
import os
import socket
import sys
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, TextIO, TypedDict

import uvicorn

from app.core.settings import Settings
from app.factory import create_app

SERVICE = "jev-forest"
STARTUP_TIMEOUT_SECONDS = 30
ENV_TEMPLATE = (
    "# Jev Forest desktop settings. Restart the application after editing.\n"
    "# Obtain your own key to enable the optional Jev provider.\n"
    "TYPESAFE_API_KEY=\n"
    "JEV_MODEL=jev-latest\n"
    "JEV_PERSIST_INPUTS=false\n"
)


class ReadyMessage(TypedDict):
    service: Literal["jev-forest"]
    event: Literal["ready"]
    url: str
    port: int


class DesktopServer(uvicorn.Server):
    def __init__(self, config: uvicorn.Config):
        super().__init__(config)
        self.ready = asyncio.Event()

    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        await super().startup(sockets=sockets)
        if self.started:
            self.ready.set()


@dataclass(frozen=True)
class DesktopPaths:
    data: Path
    assets: Path

    @classmethod
    def validate(cls, data: Path, assets: Path) -> "DesktopPaths":
        if not data.is_absolute() or not assets.is_absolute():
            raise ValueError("Desktop directories must be absolute")
        data, assets = data.resolve(), assets.resolve()
        if data.is_relative_to(assets):
            raise ValueError("Writable data must be outside application resources")
        if not (assets / "frontend" / "index.html").is_file():
            raise ValueError("Exported frontend is missing")
        if not (assets / "examples").is_dir():
            raise ValueError("Bundled examples are missing")
        return cls(data=data, assets=assets)

    def settings(self, origin: str) -> Settings:
        self.data.mkdir(parents=True, exist_ok=True)
        env_file = self.data / ".env"
        try:
            with env_file.open("x", encoding="utf-8") as handle:
                handle.write(ENV_TEMPLATE)
        except FileExistsError:
            pass  # Keep the user's credentials and preferences exactly as written.
        return Settings(
            _env_file=env_file,
            data_dir=self.data,
            examples_dir=self.assets / "examples",
            frontend_dir=self.assets / "frontend",
            frontend_origin=origin,
        )


class ParentProcess:
    """Retain the original Windows process handle so PID reuse cannot hide parent exit."""

    def __init__(self, pid: int):
        if pid <= 0:
            raise ValueError("Parent PID must be positive")
        self.pid, self.handle, self.kernel = pid, None, None
        if os.name == "nt":
            from ctypes import wintypes

            self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
            self.kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            self.kernel.OpenProcess.restype = wintypes.HANDLE
            self.kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
            self.kernel.WaitForSingleObject.restype = wintypes.DWORD
            self.kernel.CloseHandle.argtypes = [wintypes.HANDLE]
            self.kernel.CloseHandle.restype = wintypes.BOOL
            self.handle = self.kernel.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
            if not self.handle:
                raise OSError("Parent process is unavailable")

    def alive(self) -> bool:
        if self.kernel is not None:
            result = self.kernel.WaitForSingleObject(self.handle, 0)
            if result == 0xFFFFFFFF:  # WAIT_FAILED
                raise OSError("Parent process could not be monitored")
            return result == 0x00000102  # WAIT_TIMEOUT
        try:
            os.kill(self.pid, 0)  # POSIX only: signal zero never terminates the process.
            return True
        except ProcessLookupError:
            return False
        except PermissionError:
            return True

    def close(self) -> None:
        if self.kernel is not None and self.handle is not None:
            self.kernel.CloseHandle(self.handle)
            self.handle = None


def bind_loopback() -> socket.socket:
    """Keep ownership of an OS-selected port from allocation through server startup."""
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        if os.name == "nt":
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        listener.bind(("127.0.0.1", 0))
        listener.listen(socket.SOMAXCONN)
        listener.setblocking(False)
        return listener
    except BaseException:
        listener.close()
        raise


def read_control(stream: TextIO, stop: Callable[[], None]) -> None:
    """A daemon reader cannot hold process exit open if parent death closes another path."""
    try:
        for command in stream:
            if command.strip() == "shutdown":
                break
    except (OSError, ValueError):
        pass
    finally:
        stop()  # EOF and broken control pipes also end this desktop-owned service.


async def watch_parent(parent: ParentProcess, stop: asyncio.Event) -> None:
    try:
        while not stop.is_set():
            if not parent.alive():
                stop.set()
                return
            try:
                await asyncio.wait_for(stop.wait(), timeout=0.25)
            except TimeoutError:
                pass
    except OSError:
        stop.set()


async def serve(paths: DesktopPaths, parent: ParentProcess) -> None:
    listener = bind_loopback()
    try:
        await serve_socket(paths, parent, listener)
    finally:
        listener.close()


async def serve_socket(paths: DesktopPaths, parent: ParentProcess, listener: socket.socket) -> None:
    port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    server = DesktopServer(
        uvicorn.Config(
            create_app(paths.settings(origin), origins=[origin]),
            host="127.0.0.1",
            port=port,
            loop="asyncio",
            http="h11",
            ws="none",
            lifespan="on",
            log_config=None,
            log_level="warning",
            access_log=False,
            timeout_graceful_shutdown=10,
        )
    )
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()

    def stop_from_thread() -> None:
        try:
            loop.call_soon_threadsafe(stop.set)
        except RuntimeError:
            pass  # The loop already completed shutdown.

    if sys.stdin is None:
        listener.close()
        raise RuntimeError("Desktop control pipe is unavailable")
    threading.Thread(
        target=read_control,
        args=(sys.stdin, stop_from_thread),
        name="desktop-control",
        daemon=True,
    ).start()
    parent_task = asyncio.create_task(watch_parent(parent, stop))
    server_task = asyncio.create_task(server.serve(sockets=[listener]))
    stop_task = asyncio.create_task(stop.wait())
    started_task = asyncio.create_task(server.ready.wait())
    try:
        async with asyncio.timeout(STARTUP_TIMEOUT_SECONDS):
            await asyncio.wait(
                (server_task, stop_task, started_task), return_when=asyncio.FIRST_COMPLETED
            )
        if server_task.done():
            await server_task
            raise RuntimeError("Desktop server did not start")
        if not stop.is_set():
            ready: ReadyMessage = dict(service=SERVICE, event="ready", url=origin, port=port)
            print(json.dumps(ready), flush=True)
        await asyncio.wait((server_task, stop_task), return_when=asyncio.FIRST_COMPLETED)
    finally:
        server.should_exit = True
        stop.set()
        try:
            await asyncio.wait_for(server_task, timeout=15)
        finally:
            parent_task.cancel()
            stop_task.cancel()
            started_task.cancel()
            await asyncio.gather(parent_task, stop_task, started_task, return_exceptions=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--assets-dir", type=Path, required=True)
    parser.add_argument("--parent-pid", type=int, default=os.getppid())
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.WARNING, stream=sys.stderr)
    parent = None
    try:
        paths = DesktopPaths.validate(args.data_dir, args.assets_dir)
        parent = ParentProcess(args.parent_pid)
        asyncio.run(serve(paths, parent))
        return 0
    except (Exception, KeyboardInterrupt):
        # Do not serialize validation errors, environment values, paths, or credentials.
        print(
            json.dumps(
                {
                    "service": SERVICE,
                    "event": "error",
                    "message": "Desktop backend could not start or shut down cleanly.",
                }
            ),
            file=sys.stderr,
            flush=True,
        )
        return 1
    finally:
        if parent is not None:
            parent.close()


if __name__ == "__main__":
    raise SystemExit(main())
