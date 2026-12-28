"""The MCP tools that change a speaker: set_speaker_photo and
remove_speaker_photo. They change what the user changes in the Speakers window,
through the same service (app/services/speaker_changes.py), and an open window
shows it at once. A speaker is named by @handle, never by id, so only a speaker
with a name can be changed."""
from __future__ import annotations

from collections.abc import Callable
from typing import Annotated

from mcp.server.mcpserver import MCPServer
from mcp_types import CallToolResult
from pydantic import Field

from app.mcp.read_tools import answer, speaker_by_handle
from app.mcp.tools import Refused
from app.services.photo_file import SQUARE_TYPE, PhotoFileError, read_photo_file, square_photo
from app.services.search_service import SearchService
from app.services.speaker_changes import SpeakerChanges
from app.services.speaker_memory_service import SpeakerMemoryService
from app.services.transcript_storage_service import TranscriptStorageService

Speaker = Annotated[str, Field(description="The speaker's @handle, from list_speakers.")]


def _who(memory: SpeakerMemoryService, spk_id: str) -> str:
    return f"{memory.get_name(spk_id)} @{memory.get_handle(spk_id)}"


def _refuse_replacing(memory: SpeakerMemoryService, spk_id: str) -> None:
    if memory.get_photo(spk_id):
        raise Refused(f"{_who(memory, spk_id)} already has a photo: "
                      "call set_speaker_photo with replace=true to replace it.")


def set_photo(storage, memory, search, speaker: str, path: str, replace: bool) -> str:
    spk_id = speaker_by_handle(search, speaker)
    if not replace:
        _refuse_replacing(memory, spk_id)
    try:
        square = square_photo(read_photo_file(path))
    except PhotoFileError as refusal:
        raise Refused(str(refusal))
    # The user may have set a photo, or renamed or deleted the speaker, while the
    # picture was read.
    with memory.lock:
        spk_id = speaker_by_handle(search, speaker)
        if not replace:
            _refuse_replacing(memory, spk_id)
        done = "Replaced" if memory.get_photo(spk_id) else "Set"
        try:
            SpeakerChanges(memory, storage).set_photo(spk_id, square, SQUARE_TYPE)
        except OSError:
            raise Refused("The photo could not be saved: check that the disk is not full and try again.")
        return f"{done} the photo of {_who(memory, spk_id)}."


def remove_photo(storage, memory, search, speaker: str) -> str:
    with memory.lock:
        spk_id = speaker_by_handle(search, speaker)
        if not memory.get_photo(spk_id):
            return f"{_who(memory, spk_id)} has no photo: nothing was removed."
        SpeakerChanges(memory, storage).remove_photo(spk_id)
        return f"Removed the photo of {_who(memory, spk_id)}."


def register_speaker_tools(server: MCPServer, storage: Callable[[], TranscriptStorageService],
                           memory: Callable[[], SpeakerMemoryService], search: Callable[[], SearchService]) -> None:
    """Adds the tools to the server; storage, memory and search give the services each call uses."""

    @server.tool()
    def set_speaker_photo(
        speaker: Speaker,
        path: Annotated[str, Field(description="Absolute path of a JPEG, PNG or WebP image on this computer, up to 20 MB.")],
        replace: Annotated[bool, Field(description="Replace the photo the speaker already has.")] = False,
    ) -> CallToolResult:
        """Set the photo of a speaker from an image file on this computer: the middle of the image,
        cut to a square, becomes their avatar in Sonorus. A photo already there (list_speakers says
        who has one) is replaced only with replace=true, and cannot be brought back."""
        return answer(lambda: set_photo(storage(), memory(), search(), speaker, path, replace))

    @server.tool()
    def remove_speaker_photo(speaker: Speaker) -> CallToolResult:
        """Remove the photo of a speaker: their avatar shows their initials again. The photo cannot be
        brought back."""
        return answer(lambda: remove_photo(storage(), memory(), search(), speaker))
