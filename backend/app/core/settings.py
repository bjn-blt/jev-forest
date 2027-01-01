from pathlib import Path
from urllib.parse import urlparse

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env", env_prefix="JEV_", extra="ignore"
    )
    typesafe_api_key: SecretStr = Field(default=SecretStr(""), validation_alias="TYPESAFE_API_KEY")
    model: str = "jev-latest"
    timeout_seconds: float = Field(default=20, gt=0, le=120)
    retries: int = Field(default=2, ge=0, le=5)
    provider_concurrency: int = Field(default=8, ge=1, le=32)
    max_active_runs: int = Field(default=8, ge=1, le=32)
    persist_inputs: bool = False
    frontend_origin: str | None = None
    data_dir: Path = PROJECT_ROOT / "data"
    examples_dir: Path = PROJECT_ROOT / "examples"
    frontend_dir: Path | None = None
    input_price_per_million: float | None = Field(default=None, ge=0)
    output_price_per_million: float | None = Field(default=None, ge=0)

    @field_validator("frontend_origin")
    @classmethod
    def local_frontend(cls, value: str | None) -> str | None:
        if value is None:
            return None
        url = urlparse(value)
        if (
            url.scheme != "http"
            or url.hostname not in ("localhost", "127.0.0.1")
            or url.path not in ("", "/")
            or url.query
            or url.fragment
            or url.username
            or url.password
            or not url.port
        ):
            raise ValueError("Frontend origin must be an explicit HTTP loopback origin with a port")
        return value.rstrip("/")
