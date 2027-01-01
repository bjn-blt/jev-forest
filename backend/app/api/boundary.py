"""Reject oversized streamed bodies and browser requests from unapproved origins."""

from starlette.responses import JSONResponse

ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"]


class LocalBoundary:
    def __init__(self, app, max_bytes: int = 262_144, origins: list[str] | None = None):
        self.app, self.max_bytes = app, max_bytes
        self.origins = ORIGINS if origins is None else origins

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = dict(scope["headers"])
        origin = headers.get(b"origin", b"").decode("latin1")
        # CORS alone doesn't stop cross-origin side effects.
        if origin and origin not in self.origins:
            return await JSONResponse(
                {
                    "error": {
                        "code": "origin_denied",
                        "message": "Only the local Studio origins are permitted",
                    }
                },
                status_code=403,
            )(scope, receive, send)
        if scope["method"] not in ("POST", "PUT", "PATCH"):
            return await self.app(scope, receive, send)
        if not headers.get(b"content-type", b"").startswith(b"application/json"):
            return await JSONResponse(
                {"error": {"code": "content_type", "message": "Use application/json"}},
                status_code=415,
            )(scope, receive, send)
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body.extend(message.get("body", b""))
            if len(body) > self.max_bytes:
                return await JSONResponse(
                    {"error": {"code": "request_too_large", "message": "Request exceeds 256 KiB"}},
                    status_code=413,
                )(scope, receive, send)
            if not message.get("more_body", False):
                break
        delivered = False

        async def replay():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            return await receive()

        return await self.app(scope, replay, send)
