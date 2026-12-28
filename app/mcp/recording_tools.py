"""The MCP tool that changes a recording itself: rename_recording. The title is
written as PATCH /transcripts/{id} writes it, and an open window shows it at
once (transcript_renamed)."""
from __future__ import annotations

from collections.abc import Callable
from typing import Annotated

from mcp.server.mcpserver import MCPServer
from mcp_types import CallToolResult
from pydantic import Field

from app.mcp.read_tools import RecordingId, answer, recording_not_found
from app.mcp.tools import Refused, one_line
from app.services.transcript_storage_service import TITLE_MAX_LENGTH, TranscriptStorageService


def rename(storage: TranscriptStorageService, recording_id: int, title: str) -> str:
    title = one_line(title)
    if not title:
        raise Refused("The title is empty: give the title to show.")
    if len(title) > TITLE_MAX_LENGTH:
        raise Refused(f"The title is longer than {TITLE_MAX_LENGTH} characters: give a shorter one.")
    meta = storage.recording_meta(recording_id)
    if meta is None:
        raise recording_not_found(recording_id)
    if meta["title"] == title:
        return f'Recording {recording_id} is already called "{title}".'
    if not storage.update_title(recording_id, title):  # deleted meanwhile
        raise recording_not_found(recording_id)
    return f'Renamed recording {recording_id} from "{meta["title"]}" to "{title}".'


def register_recording_tools(server: MCPServer, storage: Callable[[], TranscriptStorageService]) -> None:
    """Adds the tool to the server; storage gives the service each call uses."""

    @server.tool()
    def rename_recording(
        recording_id: RecordingId,
        title: Annotated[str, Field(description="The new title: one line, up to 200 characters.")],
    ) -> CallToolResult:
        """Give a recording a new title, shown in Sonorus at once and found by search. It replaces the
        title the recording has, also one the user wrote; the answer has the old one, to put it back."""
        return answer(lambda: rename(storage(), recording_id, title))
