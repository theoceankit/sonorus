"""Who the backend answers (app/api/access.py): never a page of another site,
whatever it runs with, and with a token (SONORUS_API_TOKEN, set by the app for
the backend it starts) only a request that carries it."""
import hashlib
import hmac
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.routing import APIRoute, APIWebSocketRoute
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import app.config as config
from app.api.access import TOKEN_HEADER
from app.api.main import app

ROOT = Path(__file__).resolve().parent.parent
TOKEN = "a-token-of-this-run"
FOREIGN_ORIGINS = ["null", "https://evil.example", "http://localhost:5173", "http://localhost", "http://127.0.0.1:9000"]


@pytest.fixture(autouse=True)
def _own_files(monkeypatch, tmp_path):
    # Every route is asked, POST /data/reset too: were one let in, it finds nothing.
    monkeypatch.setattr(config, "RECORDINGS_DIR", tmp_path / "recordings")
    monkeypatch.setattr(config, "SPEAKER_PHOTOS_DIR", tmp_path / "photos")


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def token(monkeypatch):
    monkeypatch.setattr(config, "API_TOKEN", TOKEN)
    return {TOKEN_HEADER: TOKEN}


def _refused_socket(client, path, headers=None):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(path, headers=headers or {}):
            pass


# ── Other sites ───────────────────────────────────────────────────────────────

@pytest.mark.parametrize("origin", FOREIGN_ORIGINS)
def test_a_page_of_another_site_is_refused(client, origin):
    r = client.get("/queue", headers={"Origin": origin})
    assert r.status_code == 403
    assert "access-control-allow-origin" not in r.headers


def test_a_refused_request_does_nothing(client, monkeypatch):
    # A POST without a body needs no preflight: CORS alone would let it run.
    import app.api.routers.data as data
    called = []
    monkeypatch.setattr(data, "DataResetService", lambda *a, **k: called.append(1), raising=False)
    assert client.post("/data/reset", headers={"Origin": "https://evil.example"}).status_code == 403
    assert called == []


@pytest.mark.parametrize("origin", FOREIGN_ORIGINS)
def test_a_socket_of_another_site_is_refused(client, origin):
    _refused_socket(client, "/ws/queue", {"Origin": origin})


@pytest.mark.parametrize("host", ["evil.example", "evil.example:8000", "127.0.0.1.evil.example:8000", "localhost@evil.example", ""])
def test_another_host_name_is_refused(client, host):
    assert client.get("/queue", headers={"Host": host}).status_code == 421


def test_a_socket_to_another_host_name_is_refused(client):
    _refused_socket(client, "/ws/queue", {"Host": "evil.example:8000"})


@pytest.mark.parametrize("host", ["127.0.0.1:8000", "localhost:8000", "[::1]:8000", "LOCALHOST:8000", "127.0.0.1"])
def test_the_names_of_this_computer_are_let_in(client, host):
    assert client.get("/queue", headers={"Host": host}).status_code == 200


def test_the_window_and_the_backends_own_pages_are_let_in(client):
    assert client.get("/queue").status_code == 200  # a fetch of the window names no origin
    assert client.get("/queue", headers={"Origin": "http://127.0.0.1:8000"}).status_code == 200  # /docs
    with client.websocket_connect("/ws/queue", headers={"Origin": "file://"}) as ws:  # a socket of the window
        assert ws.receive_json()["type"] == "snapshot"


def test_the_token_does_not_let_another_site_in(client, token):
    assert client.get("/queue", headers={**token, "Origin": "https://evil.example"}).status_code == 403


# ── The token ─────────────────────────────────────────────────────────────────

def _paths(kind):
    for route in app.routes:
        if isinstance(route, kind):
            yield route, re.sub(r"\{[^}]+\}", "1", route.path)


def test_every_route_but_health_needs_the_token(client, token):
    asked = 0
    for route, path in _paths(APIRoute):
        if path == "/health":
            continue
        for method in route.methods:
            for headers in ({}, {TOKEN_HEADER: "wrong"}, {TOKEN_HEADER: ""}):
                assert client.request(method, path, headers=headers).status_code == 401, f"{method} {path}"
                asked += 1
    assert asked > 100


def test_the_schema_and_its_pages_need_the_token(client, token):
    for path in ("/openapi.json", "/docs", "/redoc", "/no-such-path"):
        assert client.get(path).status_code == 401, path
    assert client.get("/openapi.json", headers=token).status_code == 200


def test_every_socket_needs_the_token(client, token):
    paths = [path for _, path in _paths(APIWebSocketRoute)]
    assert "/ws/queue" in paths
    for path in paths:
        _refused_socket(client, path)
        _refused_socket(client, path, {TOKEN_HEADER: "wrong"})
    # Only as HTTP is /health open.
    _refused_socket(client, "/health")


def test_the_token_lets_in(client, token):
    assert client.get("/queue", headers=token).status_code == 200
    with client.websocket_connect("/ws/queue", headers=token) as ws:
        assert ws.receive_json()["type"] == "snapshot"


def test_a_token_of_other_characters_is_refused_not_an_error(client, token):
    assert client.get("/queue", headers={TOKEN_HEADER: b"\xff\xfe"}).status_code == 401


def test_without_a_token_of_its_own_the_backend_asks_for_none(client):
    assert config.API_TOKEN is None
    assert client.get("/queue").status_code == 200


# ── /health ───────────────────────────────────────────────────────────────────

def test_health_tells_a_stranger_only_that_this_is_sonorus(client, token):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "packaged": False, "protected": True}


def test_health_tells_the_app_everything(client, token):
    body = client.get("/health", headers=token).json()
    assert body["data_dir"] == str(config.DATA_DIR)
    assert body["pid"] == os.getpid()


def test_health_proves_the_token_without_showing_it(client, token):
    body = client.get("/health", params={"challenge": "abc123"}).json()
    assert body["proof"] == hmac.new(TOKEN.encode(), b"sonorus-health:abc123", hashlib.sha256).hexdigest()
    assert TOKEN not in str(body)
    assert "data_dir" not in body


def test_health_has_nothing_to_prove_without_a_token(client):
    assert "proof" not in client.get("/health", params={"challenge": "abc123"}).json()


# ── Start-up ──────────────────────────────────────────────────────────────────

def test_the_token_is_taken_out_of_the_environment():
    # The processes the backend starts do not inherit it.
    env = {**os.environ, "SONORUS_API_TOKEN": TOKEN}
    out = subprocess.run(
        [sys.executable, "-c", "import os, app.config as c; print(c.API_TOKEN, os.environ.get('SONORUS_API_TOKEN'))"],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=60, check=True,
    ).stdout.split()
    assert out == [TOKEN, "None"]


def test_the_installed_apps_backend_does_not_start_without_a_token(monkeypatch):
    monkeypatch.setenv("SONORUS_PACKAGED", "1")
    with pytest.raises(RuntimeError, match="SONORUS_API_TOKEN"):
        with TestClient(app):
            pass


def test_a_backend_without_a_token_says_so_in_the_log(monkeypatch):
    import app.api.main as main_module
    warnings = []
    monkeypatch.setattr(main_module.log, "warning", warnings.append)
    monkeypatch.delenv("SONORUS_PACKAGED", raising=False)
    main_module.check_access()
    assert len(warnings) == 1 and "SONORUS_API_TOKEN" in warnings[0]
    monkeypatch.setattr(config, "API_TOKEN", TOKEN)
    main_module.check_access()
    assert len(warnings) == 1
