"""Isolated, keyless backend for Playwright. Never reads the user's .env."""

import os

from pydantic import SecretStr

from app.core.settings import PROJECT_ROOT, Settings
from app.main import create_app
from app.services.storage import LocalStore

frontend_port = os.environ.get("JEV_E2E_FRONTEND_PORT", "3011")
if (
    not frontend_port.isascii()
    or not frontend_port.isdecimal()
    or not 1 <= int(frontend_port) <= 65535
):
    raise ValueError("JEV_E2E_FRONTEND_PORT must be a port between 1 and 65535")

app = create_app(
    Settings(_env_file=None, typesafe_api_key=SecretStr(""), persist_inputs=False),
    LocalStore(PROJECT_ROOT / "artifacts/e2e-data"),
    origins=[f"http://127.0.0.1:{int(frontend_port)}"],
)
