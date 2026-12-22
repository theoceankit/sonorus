"""GET/PUT /integrations/mcp: the switch of the MCP server and its key, kept by the
backend. Settings → Data → Reset turns it off and drops the key."""
from fastapi.testclient import TestClient

from app.api.dependencies import get_app_settings, get_live_recording_service
from app.api.main import app
from app.services.app_settings import AppSettings, MCP_ENABLED

OFF = {"enabled": False, "key": None}


def _settings():
    return app.dependency_overrides[get_app_settings]()


def test_the_mcp_server_is_off_by_default():
    assert TestClient(app).get("/integrations/mcp").json() == OFF


def test_put_turns_the_mcp_server_on_and_off():
    client = TestClient(app)
    settings = app.dependency_overrides[get_app_settings]()

    r = client.put("/integrations/mcp", json={"enabled": True})
    assert r.status_code == 200
    assert r.json() == {"enabled": True, "key": settings.mcp_key()}
    assert client.get("/integrations/mcp").json() == r.json()
    assert AppSettings(settings.db_path).get_bool(MCP_ENABLED) is True

    assert client.put("/integrations/mcp", json={"enabled": False}).json() == OFF
    assert client.get("/integrations/mcp").json() == OFF


def test_put_needs_a_boolean():
    assert TestClient(app).put("/integrations/mcp", json={}).status_code == 422


class _Idle:
    def is_recording(self):
        return False


def test_data_reset_turns_the_mcp_server_off(tmp_path, monkeypatch):
    import app.config as config
    from app.api.dependencies import get_memory_service, get_storage_service
    from app.services.speaker_memory_service import SpeakerMemoryService
    from app.services.transcript_storage_service import TranscriptStorageService

    monkeypatch.setattr(config, "RECORDINGS_DIR", tmp_path / "recordings")
    monkeypatch.setattr(config, "SPEAKER_PHOTOS_DIR", tmp_path / "photos")
    storage = TranscriptStorageService(db_path=str(tmp_path / "data.db"))
    memory = SpeakerMemoryService(db_path=str(tmp_path / "data.db"))
    app.dependency_overrides[get_storage_service] = lambda: storage
    app.dependency_overrides[get_memory_service] = lambda: memory
    app.dependency_overrides[get_live_recording_service] = lambda: _Idle()
    try:
        client = TestClient(app)
        key = client.put("/integrations/mcp", json={"enabled": True}).json()["key"]

        assert client.post("/data/reset").status_code == 200

        assert client.get("/integrations/mcp").json() == OFF
        assert client.put("/integrations/mcp", json={"enabled": True}).json()["key"] != key
    finally:
        for dep in (get_storage_service, get_memory_service, get_live_recording_service):
            app.dependency_overrides.pop(dep, None)


# ── The key ───────────────────────────────────────────────────────────────────

def test_the_key_is_long_and_stays_through_off_and_on_and_a_restart():
    client = TestClient(app)
    key = client.put("/integrations/mcp", json={"enabled": True}).json()["key"]
    assert len(key) >= 43  # 32 random bytes
    client.put("/integrations/mcp", json={"enabled": False})
    assert client.put("/integrations/mcp", json={"enabled": True}).json()["key"] == key
    assert AppSettings(_settings().db_path).mcp_key() == key


def test_a_server_switched_on_before_there_were_keys_gets_one():
    _settings().set_bool(MCP_ENABLED, True)
    assert _settings().mcp_key() is None
    key = TestClient(app).get("/integrations/mcp").json()["key"]
    assert key and _settings().mcp_key() == key


def test_replacing_the_key_makes_a_new_one():
    client = TestClient(app)
    key = client.put("/integrations/mcp", json={"enabled": True}).json()["key"]
    r = client.post("/integrations/mcp/key")
    assert r.status_code == 200
    assert r.json()["enabled"] is True
    assert r.json()["key"] != key
    assert client.get("/integrations/mcp").json() == r.json()


def test_no_key_is_replaced_while_the_server_is_off():
    assert TestClient(app).post("/integrations/mcp/key").status_code == 409
    assert _settings().mcp_key() is None
