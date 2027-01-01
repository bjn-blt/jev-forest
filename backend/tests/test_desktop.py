import io
import json
import os
import queue
import shutil
import socket
import subprocess
import sys
import threading
from pathlib import Path
from urllib.request import Request, urlopen

import pytest
from fastapi.testclient import TestClient

from app.core.settings import PROJECT_ROOT, Settings
from app.desktop import DesktopPaths, ParentProcess, bind_loopback, read_control
from app.factory import create_app


@pytest.fixture
def desktop_assets(tmp_path):
    assets = tmp_path / "resources"
    frontend = assets / "frontend"
    frontend.mkdir(parents=True)
    (frontend / "index.html").write_text("<h1>Desktop Studio</h1>", encoding="utf-8")
    (frontend / "404.html").write_text("<h1>Exported 404</h1>", encoding="utf-8")
    (frontend / "_next" / "static").mkdir(parents=True)
    (frontend / "_next" / "static" / "app.js").write_text("window.studio=true", encoding="utf-8")
    (frontend / "api").mkdir()
    (frontend / "api" / "hidden.txt").write_text("reserved-api-file", encoding="utf-8")
    (frontend / ".env").write_text("hidden-frontend-file", encoding="utf-8")
    shutil.copytree(PROJECT_ROOT / "examples", assets / "examples")
    return assets


def desktop_env():
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith("JEV_") and key != "TYPESAFE_API_KEY"
    }
    env["PYTHONPATH"] = str(PROJECT_ROOT / "backend")
    return env


@pytest.fixture
def launch_desktop(tmp_path, desktop_assets):
    processes = []

    def launch(parent_pid=None, data=None):
        data = data or tmp_path / f"user-data-{len(processes)}"
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "app.desktop",
                "--data-dir",
                str(data),
                "--assets-dir",
                str(desktop_assets),
                "--parent-pid",
                str(parent_pid or os.getpid()),
            ],
            cwd=tmp_path,
            env=desktop_env(),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
        )
        processes.append(process)
        output = queue.Queue()
        threading.Thread(target=lambda: output.put(process.stdout.readline()), daemon=True).start()
        line = output.get(timeout=15)
        assert line, "Desktop process did not publish a ready message"
        ready = json.loads(line)
        assert ready["service"] == "jev-forest"
        assert ready["event"] == "ready"
        return process, ready, data

    yield launch
    for process in processes:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
        for stream in (process.stdin, process.stdout, process.stderr):
            if stream is not None and not stream.closed:
                stream.close()


def test_desktop_settings_use_only_userdata_env_and_separate_asset_paths(
    tmp_path, desktop_assets, monkeypatch
):
    monkeypatch.delenv("TYPESAFE_API_KEY", raising=False)
    monkeypatch.delenv("JEV_MODEL", raising=False)
    repository_env = tmp_path / "repository.env"
    repository_env.write_text("TYPESAFE_API_KEY=repository-marker\n", encoding="utf-8")
    monkeypatch.setitem(Settings.model_config, "env_file", repository_env)
    paths = DesktopPaths.validate(tmp_path / "desktop-data", desktop_assets)
    first = paths.settings("http://127.0.0.1:41421")
    assert first.typesafe_api_key.get_secret_value() == ""
    assert first.data_dir == paths.data
    assert first.examples_dir == desktop_assets / "examples"
    assert first.frontend_dir == desktop_assets / "frontend"
    env_file = paths.data / ".env"
    assert "repository-marker" not in env_file.read_text(encoding="utf-8")
    env_file.write_text(
        "TYPESAFE_API_KEY=desktop-marker\nJEV_MODEL=desktop-model\n", encoding="utf-8"
    )
    second = paths.settings("http://127.0.0.1:41422")
    assert second.typesafe_api_key.get_secret_value() == "desktop-marker"
    assert second.model == "desktop-model"
    assert "desktop-marker" in env_file.read_text(encoding="utf-8")
    assert not (desktop_assets / "data").exists()
    assert not (desktop_assets / ".env").exists()


def test_desktop_paths_reject_bundle_writes_relative_paths_and_missing_frontend(
    tmp_path, desktop_assets
):
    with pytest.raises(ValueError, match="outside application resources"):
        DesktopPaths.validate(desktop_assets / "data", desktop_assets)
    with pytest.raises(ValueError, match="absolute"):
        DesktopPaths.validate(Path("relative-data"), desktop_assets)
    with pytest.raises(ValueError, match="frontend is missing"):
        DesktopPaths.validate(tmp_path / "data", tmp_path / "missing")
    assert not (desktop_assets / "data").exists()
    assert not (tmp_path / "data").exists()


def test_desktop_static_files_preserve_api_docs_404_and_origin_boundaries(tmp_path, desktop_assets):
    origin = "http://127.0.0.1:41423"
    paths = DesktopPaths.validate(tmp_path / "data", desktop_assets)
    with TestClient(create_app(paths.settings(origin), origins=[origin])) as client:
        assert client.get("/").text == "<h1>Desktop Studio</h1>"
        head = client.head("/")
        assert head.status_code == 200 and head.content == b""
        asset = client.get("/_next/static/app.js")
        assert asset.status_code == 200
        assert "javascript" in asset.headers["content-type"]
        assert client.get("/unknown-route").status_code == 404
        assert "Exported 404" in client.get("/unknown-route").text
        for path in ("/api/hidden.txt", "/api/absent", "/docs/absent", "/.env"):
            response = client.get(path)
            assert response.status_code == 404
            assert "Desktop Studio" not in response.text
            assert "reserved-api-file" not in response.text
            assert "hidden-frontend-file" not in response.text
        assert client.get("/api/health", headers={"Origin": origin}).status_code == 200
        assert client.get("/api/evaluations/preset").status_code == 200
        assert "Swagger UI" in client.get("/docs").text
        assert client.get("/redoc").status_code == 200
        assert "openapi" in client.get("/openapi.json").json()
        assert client.get("/", headers={"Origin": "http://localhost:3000"}).status_code == 403
        assert client.get("/", headers={"Origin": "https://evil.example"}).status_code == 403
        assert client.get("/", headers={"Host": "evil.example"}).status_code == 400
        config = client.get("/api/forests/customer-support").json()
        config["name"] = "Saved to user data"
        assert client.put("/api/forests/customer-support", json=config).status_code == 200
    assert json.loads((paths.data / "forests/customer-support.json").read_text())["name"] == (
        "Saved to user data"
    )
    bundled = desktop_assets / "examples/customer-support.json"
    assert "Saved to user data" not in bundled.read_text(encoding="utf-8")


def test_loopback_socket_retains_exclusive_os_assigned_port():
    with bind_loopback() as listener:
        host, port = listener.getsockname()
        assert host == "127.0.0.1"
        assert 0 < port <= 65535
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as duplicate:
            with pytest.raises(OSError):
                duplicate.bind((host, port))


def test_control_protocol_handles_shutdown_and_eof_without_echoing_commands(capsys):
    stops = []
    read_control(io.StringIO("ignored-private-command\nshutdown\n"), lambda: stops.append(True))
    read_control(io.StringIO(""), lambda: stops.append(True))
    assert stops == [True, True]
    assert capsys.readouterr().out == ""
    with pytest.raises(ValueError, match="positive"):
        ParentProcess(0)


def test_desktop_process_ready_is_usable_and_shutdown_persists_active_runs(launch_desktop):
    process, ready, data = launch_desktop()
    assert ready["url"] == f"http://127.0.0.1:{ready['port']}"
    with urlopen(ready["url"] + "/api/health", timeout=3) as response:
        assert json.load(response)["jev_available"] is False
    with urlopen(ready["url"] + "/", timeout=3) as response:
        assert "Desktop Studio" in response.read().decode()
    request = Request(
        ready["url"] + "/api/executions",
        data=json.dumps(
            {
                "forest_id": "customer-support",
                "input": {"message": "private-desktop-shutdown"},
                "options": {"mock_latency_ms": 2000},
            }
        ).encode(),
        headers={"Content-Type": "application/json", "Origin": ready["url"]},
        method="POST",
    )
    with urlopen(request, timeout=3) as response:
        identifier = json.load(response)["id"]
    process.stdin.write("shutdown\n")
    process.stdin.flush()
    assert process.wait(timeout=10) == 0
    run_file = data / "runs" / f"{identifier}.json"
    run = json.loads(run_file.read_text(encoding="utf-8"))
    assert run["status"] == "failed"
    assert run["finished_at"] is not None
    assert all(node["status"] not in ("pending", "running") for node in run["nodes"])
    assert "private-desktop-shutdown" not in run_file.read_text(encoding="utf-8")
    assert process.stdout.read() == ""


def test_desktop_process_stops_on_control_pipe_eof(launch_desktop):
    process, _, _ = launch_desktop()
    process.stdin.close()
    assert process.wait(timeout=10) == 0


def test_desktop_process_stops_when_parent_dies_with_control_pipe_still_open(launch_desktop):
    parent = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        process, _, _ = launch_desktop(parent_pid=parent.pid)
        parent.terminate()
        parent.wait(timeout=5)
        assert not process.stdin.closed
        assert process.wait(timeout=10) == 0
    finally:
        if parent.poll() is None:
            parent.terminate()
            parent.wait(timeout=5)


def test_desktop_startup_errors_never_echo_config_or_credentials(tmp_path, desktop_assets):
    data = tmp_path / "data"
    data.mkdir()
    original = "TYPESAFE_API_KEY=private-key-marker\nJEV_MAX_ACTIVE_RUNS=private-invalid-marker\n"
    (data / ".env").write_text(original, encoding="utf-8")
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "app.desktop",
            "--data-dir",
            str(data),
            "--assets-dir",
            str(desktop_assets),
            "--parent-pid",
            str(os.getpid()),
        ],
        cwd=tmp_path,
        env=desktop_env(),
        input="",
        capture_output=True,
        text=True,
        timeout=15,
    )
    assert result.returncode == 1
    assert result.stdout == ""
    assert json.loads(result.stderr)["event"] == "error"
    assert "private-key-marker" not in result.stderr
    assert "private-invalid-marker" not in result.stderr
    assert (data / ".env").read_text(encoding="utf-8") == original
