"""The MCP tool that renames a recording, rename_recording, called by the SDK's
client against a temporary database, as in test_mcp_note_tools.py."""
import httpx2
import pytest
from mcp import Client
from mcp.client.streamable_http import streamable_http_client

from mcp_access import key_header

from app.api.dependencies import get_app_settings, get_memory_service, get_storage_service
from app.api.main import app, mcp_endpoint
from app.models.segment import Segment
from app.models.transcript import Transcript
from app.services.app_events import AppEvents
from app.services.app_settings import MCP_ENABLED
from app.services.speaker_memory_service import SpeakerMemoryService
from app.services.transcript_storage_service import TranscriptStorageService

URL = "http://127.0.0.1:8000/mcp"


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def seen():
    return []


@pytest.fixture
def services(tmp_path, seen):
    db = str(tmp_path / "data.db")
    bus = AppEvents()
    bus.subscribe(seen.append)
    storage = TranscriptStorageService(db_path=db, events=bus)
    memory = SpeakerMemoryService(db_path=db, photos_dir=tmp_path / "speaker_photos")
    app.dependency_overrides[get_storage_service] = lambda: storage
    app.dependency_overrides[get_memory_service] = lambda: memory
    app.dependency_overrides[get_app_settings]().set_bool(MCP_ENABLED, True)
    yield storage, memory
    app.dependency_overrides.pop(get_storage_service, None)
    app.dependency_overrides.pop(get_memory_service, None)


@pytest.fixture
def recording(services, seen):
    storage = services[0]
    db_id = storage.save(Transcript(audio_path="recordings/standup.wav", language="en",
                                    segments=[Segment(0.0, 1.0, "Hello", "SPEAKER_00")]))
    seen.clear()
    return db_id


async def _with_client(use):
    async with mcp_endpoint.running(), httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=app), base_url="http://127.0.0.1:8000", headers=key_header()
    ) as http:
        async with Client(streamable_http_client(URL, http_client=http)) as client:
            return await use(client)


async def _call(tool, /, **arguments):
    result = await _with_client(lambda client: client.call_tool(tool, arguments))
    return result.content[0].text, bool(result.is_error)


def _title(services, db_id):
    return services[0].recording_meta(db_id)["title"]


@pytest.mark.anyio
async def test_a_recording_is_renamed_found_and_announced(services, recording, seen):
    text, refused = await _call("rename_recording", recording_id=recording, title="  Budget\nreview ")
    assert (text, refused) == (f'Renamed recording {recording} from "standup" to "Budget review".', False)
    assert _title(services, recording) == "Budget review"
    assert seen == [{"type": "transcript_renamed", "transcript_id": recording, "title": "Budget review"}]
    found, _ = await _call("search", query="budget")
    assert f"recording_id {recording}" in found


@pytest.mark.anyio
async def test_the_title_it_has_is_not_written_again(services, recording, seen):
    await _call("rename_recording", recording_id=recording, title="Budget")
    text, refused = await _call("rename_recording", recording_id=recording, title="Budget")
    assert (text, refused) == (f'Recording {recording} is already called "Budget".', False)
    assert len(seen) == 1


@pytest.mark.anyio
@pytest.mark.parametrize("title, line", [
    (" \n ", "The title is empty: give the title to show."),
    ("x" * 201, "The title is longer than 200 characters: give a shorter one."),
])
async def test_a_title_the_app_would_not_take_is_refused(services, recording, seen, title, line):
    assert await _call("rename_recording", recording_id=recording, title=title) == (line, True)
    assert _title(services, recording) == "standup" and seen == []


@pytest.mark.anyio
async def test_the_longest_title_is_taken(services, recording):
    _, refused = await _call("rename_recording", recording_id=recording, title=" " + "x" * 200 + " ")
    assert not refused and _title(services, recording) == "x" * 200


@pytest.mark.anyio
async def test_an_unknown_recording_is_refused(services):
    assert await _call("rename_recording", recording_id=999, title="Budget") == (
        "Recording 999 not found: use list_recordings to see recording_ids.", True)
