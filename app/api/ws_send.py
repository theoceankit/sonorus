"""WebSockets that only send: they end as soon as the socket closes.

A route that only sends learns of a close only when its next send fails, which
for a quiet socket is its next heartbeat. On SIGTERM uvicorn closes every
WebSocket (1012) and then waits for their routes before the app's shutdown, so
each such route held the backend until the graceful shutdown ran out."""
import asyncio
from collections.abc import Awaitable, Callable

from fastapi import WebSocket, WebSocketDisconnect


async def _until_closed(websocket: WebSocket) -> None:
    """Read until the socket closes. The clients send nothing; whatever they do
    send is dropped."""
    while (await websocket.receive())["type"] != "websocket.disconnect":
        pass


async def send_until_closed(websocket: WebSocket, send: Callable[[], Awaitable[None]]) -> None:
    """Run `send()` until it returns or the socket closes, whichever comes first.
    A send to a socket already closed is an ordinary end too."""
    sending = asyncio.ensure_future(send())
    closing = asyncio.ensure_future(_until_closed(websocket))
    try:
        await asyncio.wait({sending, closing}, return_when=asyncio.FIRST_COMPLETED)
    except asyncio.CancelledError:
        # uvicorn cancels the routes still running when its graceful shutdown
        # runs out (an MCP client holding a stream open), and logs every route
        # that raises as "Exception in ASGI application" with a traceback. This
        # route ends here either way and nothing awaits it, so it just returns.
        pass
    finally:
        for task in (sending, closing):
            task.cancel()
        await asyncio.wait({sending, closing})
    if not closing.cancelled():
        closing.exception()  # a receive after the close: nothing to report
    if not sending.cancelled():
        error = sending.exception()
        if error is not None and not isinstance(error, (WebSocketDisconnect, RuntimeError)):
            raise error
