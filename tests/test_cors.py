"""Which page may read the backend's answers across origins: only the Vite dev
server, when npm run dev:ui asks for it, and never of a backend the packaged app
started. The built UI is a file and needs no CORS (docs/api/endpoints.md)."""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

import app.config as config
from app.api.access import LocalOnly, TokenRequired
from app.api.main import app, cors_origins

DEV_ORIGIN = "http://localhost:5173"
DEV_ENV = {"SONORUS_DEV_UI_ORIGIN": DEV_ORIGIN}


def _dev_app():
    target = FastAPI()
    target.add_middleware(TokenRequired)
    target.add_middleware(CORSMiddleware, allow_origins=cors_origins(DEV_ENV), allow_methods=["*"], allow_headers=["*"])
    target.add_middleware(LocalOnly, dev_origin=lambda: DEV_ORIGIN)
    target.get("/queue")(lambda: {})
    return target


def _preflight(target, origin):
    return TestClient(target).options("/queue", headers={"Origin": origin, "Access-Control-Request-Method": "PUT"})


def test_no_page_is_allowed_by_default():
    assert cors_origins({}) == []


def test_dev_origin_is_added_on_request():
    assert cors_origins(DEV_ENV) == [DEV_ORIGIN]


def test_packaged_backend_ignores_the_dev_origin():
    assert cors_origins({**DEV_ENV, "SONORUS_PACKAGED": "1"}) == []


def test_app_refuses_file_pages_of_a_browser_and_the_dev_server_by_default():
    assert _preflight(app, "null").status_code == 403
    assert _preflight(app, DEV_ORIGIN).status_code == 403


def test_requested_dev_origin_passes_the_preflight_without_the_token(monkeypatch):
    # A browser sends no headers of its own with a preflight.
    monkeypatch.setattr(config, "API_TOKEN", "t")
    r = _preflight(_dev_app(), DEV_ORIGIN)
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == DEV_ORIGIN


def test_the_dev_page_can_read_why_it_was_refused(monkeypatch):
    monkeypatch.setattr(config, "API_TOKEN", "t")
    r = TestClient(_dev_app()).get("/queue", headers={"Origin": DEV_ORIGIN})
    assert r.status_code == 401
    assert r.headers["access-control-allow-origin"] == DEV_ORIGIN
