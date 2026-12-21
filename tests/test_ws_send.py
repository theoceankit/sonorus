"""send_until_closed: a WebSocket that only sends ends as soon as it is closed,
by its client or by the server stopping, not at its next send."""
import asyncio

import pytest
from starlette.websockets import WebSocketDisconnect

from app.api.ws_send import send_until_closed


class FakeSocket:
    """Closed when `close()` is called; every send is recorded."""

    def __init__(self):
        self.sent: list = []
        self._closed = asyncio.Event()

    def close(self, code: int = 1000) -> None:
        self.code = code
        self._closed.set()

    async def receive(self) -> dict:
        await self._closed.wait()
        return {"type": "websocket.disconnect", "code": self.code}

    async def send_json(self, data) -> None:
        if self._closed.is_set():
            raise WebSocketDisconnect(self.code)
        self.sent.append(data)


async def _quiet(ws: FakeSocket) -> None:
    await ws.send_json({"type": "connected"})
    await asyncio.sleep(30)  # a heartbeat far away


def test_a_close_ends_it_before_the_next_send():
    async def main():
        ws = FakeSocket()
        task = asyncio.create_task(send_until_closed(ws, lambda: _quiet(ws)))
        await asyncio.sleep(0.01)
        ws.close(1012)  # what uvicorn does to every socket on SIGTERM
        await asyncio.wait_for(task, 1)
        return ws

    assert asyncio.run(main()).sent == [{"type": "connected"}]


def test_it_ends_when_the_sending_ends():
    async def main():
        ws = FakeSocket()

        async def once():
            await ws.send_json({"type": "done"})

        await asyncio.wait_for(send_until_closed(ws, once), 1)
        return ws

    assert asyncio.run(main()).sent == [{"type": "done"}]


def test_a_send_to_a_closed_socket_is_an_ordinary_end():
    async def main():
        ws = FakeSocket()

        async def send_after_close():
            ws.close()
            await ws.send_json({"type": "late"})

        await asyncio.wait_for(send_until_closed(ws, send_after_close), 1)

    asyncio.run(main())


def test_a_cancelled_route_ends_without_an_error():
    # uvicorn cancels what is still running when its graceful shutdown runs out,
    # and logs every route that raises with a traceback.
    async def main():
        ws = FakeSocket()
        task = asyncio.create_task(send_until_closed(ws, lambda: _quiet(ws)))
        await asyncio.sleep(0.01)
        task.cancel()
        return await asyncio.wait_for(task, 1)

    assert asyncio.run(main()) is None


def test_an_error_of_the_sending_is_not_hidden():
    async def main():
        ws = FakeSocket()

        async def broken():
            raise ValueError("bug")

        await send_until_closed(ws, broken)

    with pytest.raises(ValueError):
        asyncio.run(main())
