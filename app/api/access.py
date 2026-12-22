"""Who the backend answers. It listens on 127.0.0.1, which every user of the
computer and every page in a browser can reach, so two checks stand before the
routes:

- LocalOnly, always: a request of a page of another site (Origin) or to another
  host name (Host, DNS rebinding) is refused before anything runs. CORS cannot do
  that: it only hides the answer of a request, and does not cover WebSockets.
- TokenRequired, when the app started the backend: only a request that carries the
  token of this run (SONORUS_API_TOKEN), which the app adds to the requests of its
  window, is answered. This keeps out other users of the computer. A program of the
  same user is not kept out: it can read the data files themselves.

Both are plain ASGI: BaseHTTPMiddleware would not see WebSockets."""
import hashlib
import hmac
import os
from collections.abc import Callable

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

import app.config as config

TOKEN_HEADER = "X-Sonorus-Token"
LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]"}
# The window's page is a file: its fetches name no origin, its sockets this one.
WINDOW_ORIGIN = "file://"
# Answered without the token: /health shows a stranger nothing (app/api/main.py),
# /mcp asks for a key of its own (app/mcp/endpoint.py).
OPEN_PATHS = {"/health", "/mcp"}


def dev_origin(env=os.environ) -> str | None:
    """The Vite dev server that serves the UI under npm run dev:ui. Never for a
    packaged backend: any page on that port could then call it."""
    return None if env.get("SONORUS_PACKAGED") == "1" else env.get("SONORUS_DEV_UI_ORIGIN") or None


def has_token(scope: Scope) -> bool:
    """Whether the request may see everything: it carries the token, or the
    backend was started without one."""
    if config.API_TOKEN is None:
        return True
    given = Headers(scope=scope).get(TOKEN_HEADER, "")
    return same_secret(given, config.API_TOKEN)


def same_secret(given: str, secret: str) -> bool:
    # As bytes: compare_digest takes only ASCII strings.
    return hmac.compare_digest(given.encode("utf-8"), secret.encode("utf-8"))


def health_proof(challenge: str) -> str | None:
    """Shows the app that this backend knows its token, without the app sending
    the token to whatever holds the port (electron/backend-access.js)."""
    if config.API_TOKEN is None:
        return None
    return hmac.new(config.API_TOKEN.encode("utf-8"), f"sonorus-health:{challenge}".encode("utf-8"),
                    hashlib.sha256).hexdigest()


def _host_name(host: str) -> str:
    name, colon, port = host.rpartition(":")
    return (name if colon and port.isdigit() else host).lower()


async def _refuse(status: int, detail: str, scope: Scope, receive: Receive, send: Send) -> None:
    if scope["type"] == "websocket":
        await receive()  # websocket.connect; closed before it is accepted: HTTP 403
        await send({"type": "websocket.close", "code": 1008, "reason": detail})
        return
    await JSONResponse({"detail": detail}, status_code=status)(scope, receive, send)


class LocalOnly:
    def __init__(self, app: ASGIApp, dev_origin: Callable[[], str | None] = dev_origin):
        self.app = app
        self.dev_origin = dev_origin

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket"):
            headers = Headers(scope=scope)
            host = headers.get("host", "")
            if _host_name(host) not in LOCAL_HOSTS:
                await _refuse(421, "Not a name of this computer", scope, receive, send)
                return
            origin = headers.get("origin")
            if origin is not None and origin not in (f"http://{host}", WINDOW_ORIGIN, self.dev_origin()):
                await _refuse(403, "Not for pages of other sites", scope, receive, send)
                return
        await self.app(scope, receive, send)


class TokenRequired:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket"):
            is_open = scope["type"] == "http" and scope["path"] in OPEN_PATHS
            if not is_open and not has_token(scope):
                # An agent without the key shows this: refused by /mcp, it tries to
                # register at another address first.
                await _refuse(401, "Only the Sonorus window may use this. An agent needs the key: "
                                   "copy the command in Sonorus, Settings, Integrations",
                              scope, receive, send)
                return
        await self.app(scope, receive, send)
