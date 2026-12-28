"""The MCP tools that change a speaker: set_speaker_photo and
remove_speaker_photo. Called by the SDK's client against a temporary database,
as in test_mcp_note_tools.py."""
import io

import httpx2
import pytest
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from PIL import Image

from mcp_access import key_header

from app.api.dependencies import get_app_settings, get_memory_service, get_storage_service
from app.api.main import app, mcp_endpoint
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
def anna(services):
    return services[1].create_named_speaker("Anna Petrova", handle="anna")


@pytest.fixture
def picture(tmp_path):
    path = tmp_path / "picture.png"
    Image.new("RGB", (600, 400), "red").save(path)
    return str(path)


async def _with_client(use):
    async with mcp_endpoint.running(), httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=app), base_url="http://127.0.0.1:8000", headers=key_header()
    ) as http:
        async with Client(streamable_http_client(URL, http_client=http)) as client:
            return await use(client)


async def _call(name, **arguments):
    result = await _with_client(lambda client: client.call_tool(name, arguments))
    return result.content[0].text, bool(result.is_error)


def _photo(memory, spk_id):
    return (memory.photos_dir / memory.get_photo(spk_id)).read_bytes()


@pytest.mark.anyio
async def test_the_photo_tools_are_listed_with_their_parameters(services):
    listed = await _with_client(lambda client: client.list_tools())
    tools = {tool.name: tool for tool in listed.tools}
    assert set(tools["set_speaker_photo"].input_schema["required"]) == {"speaker", "path"}
    assert set(tools["remove_speaker_photo"].input_schema["required"]) == {"speaker"}


@pytest.mark.anyio
@pytest.mark.parametrize("handle", ["anna", "@anna", " @Anna "])
async def test_a_photo_is_set_by_handle_as_a_square_and_announced(services, anna, picture, seen, handle):
    _, memory = services
    assert await _call("set_speaker_photo", speaker=handle, path=picture) == ("Set the photo of Anna Petrova @anna.", False)
    assert Image.open(io.BytesIO(_photo(memory, anna))).size == (256, 256)
    assert seen == [{"type": "speaker_changed", "speaker_id": anna}]


@pytest.mark.anyio
async def test_a_photo_already_there_is_replaced_only_when_asked(services, anna, picture, seen):
    _, memory = services
    await _call("set_speaker_photo", speaker="@anna", path=picture)
    first = memory.get_photo(anna)
    seen.clear()
    text, refused = await _call("set_speaker_photo", speaker="@anna", path=picture)
    assert refused
    assert text == "Anna Petrova @anna already has a photo: call set_speaker_photo with replace=true to replace it."
    assert memory.get_photo(anna) == first and seen == []
    text, refused = await _call("set_speaker_photo", speaker="@anna", path=picture, replace=True)
    assert (text, refused) == ("Replaced the photo of Anna Petrova @anna.", False)
    assert [p.name for p in memory.photos_dir.iterdir()] == [memory.get_photo(anna)] != [first]
    assert len(seen) == 1


@pytest.mark.anyio
async def test_a_photo_is_removed_and_announced(services, anna, picture, seen):
    _, memory = services
    await _call("set_speaker_photo", speaker="@anna", path=picture)
    seen.clear()
    assert await _call("remove_speaker_photo", speaker="@anna") == ("Removed the photo of Anna Petrova @anna.", False)
    assert memory.get_photo(anna) is None and list(memory.photos_dir.iterdir()) == []
    assert seen == [{"type": "speaker_changed", "speaker_id": anna}]
    assert await _call("remove_speaker_photo", speaker="@anna") == ("Anna Petrova @anna has no photo: nothing was removed.", False)
    assert len(seen) == 1


@pytest.mark.anyio
@pytest.mark.parametrize("tool", ["set_speaker_photo", "remove_speaker_photo"])
async def test_an_unknown_handle_is_refused(services, anna, picture, tool):
    arguments = {"path": picture} if tool == "set_speaker_photo" else {}
    text, refused = await _call(tool, speaker="@ivan", **arguments)
    assert refused
    assert text == "No speaker has the handle @ivan: use the handle of a named speaker (list_speakers)."


@pytest.mark.anyio
async def test_a_file_that_is_no_picture_changes_nothing(services, anna, picture, tmp_path, seen):
    _, memory = services
    await _call("set_speaker_photo", speaker="@anna", path=picture)
    kept = memory.get_photo(anna)
    seen.clear()
    letter = tmp_path / "letter.txt"
    letter.write_text("secret")
    text, refused = await _call("set_speaker_photo", speaker="@anna", path=str(letter), replace=True)
    assert refused and "\n" not in text and "secret" not in text
    assert memory.get_photo(anna) == kept and seen == []


@pytest.mark.anyio
async def test_list_speakers_says_who_has_a_photo(services, anna, picture):
    services[1].create_named_speaker("Ivan", handle="ivan")
    await _call("set_speaker_photo", speaker="@anna", path=picture)
    text, _ = await _call("list_speakers")
    assert "- Anna Petrova @anna: no recordings yet, has photo\n- Ivan @ivan: no recordings yet" in text
