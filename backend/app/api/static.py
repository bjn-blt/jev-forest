"""Serve exported frontend files while retaining API and documentation boundaries."""

from starlette.exceptions import HTTPException
from starlette.responses import Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope


class FrontendStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope: Scope) -> Response:
        parts = path.replace("\\", "/").strip("/").split("/")
        if parts[0] in {"api", "docs", "redoc", "openapi.json"} or any(
            part.startswith(".") and part != "." for part in parts
        ):
            raise HTTPException(status_code=404)
        # html=True serves only existing index.html files and an optional 404.html.
        # An unknown SPA path must never receive the root application with HTTP 200.
        return await super().get_response(path, scope)
