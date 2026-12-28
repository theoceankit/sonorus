"""The MCP tools that change a speaker: edit_speaker (name, handle, emails),
set_speaker_photo and remove_speaker_photo. They change what the user changes in the Speakers window,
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
from app.mcp.tools import Refused, one_line
from app.services.photo_file import SQUARE_TYPE, PhotoFileError, read_photo_file, square_photo
from app.services.search_service import SearchService
from app.services.speaker_changes import NAME_MAX_LENGTH, SpeakerChanges
from app.services.speaker_memory_service import (
    EmailTaken, HandleTaken, InvalidEmail, InvalidHandle, SpeakerMemoryService, normalize_email,
)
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


def _new_emails(memory: SpeakerMemoryService, spk_id: str, add: str | None, remove: str | None) -> list[str] | None:
    """The speaker's addresses with one added and one removed; None: neither asked."""
    if not add and not remove:
        return None
    emails = memory.get_emails(spk_id)
    if remove:
        address = _email(remove)
        if address not in emails:
            raise Refused(f"{_who(memory, spk_id)} has no email {address}: list_speakers shows the emails.")
        emails = [email for email in emails if email != address]
    return emails + [_email(add)] if add else emails


def _email(text: str) -> str:
    try:
        return normalize_email(text)
    except InvalidEmail:
        raise Refused(f"{one_line(text)!r} is not an email address: give one such as name@example.com.")


def _namesakes(memory: SpeakerMemoryService, spk_id: str) -> str:
    """A line for the other speakers with the speaker's name, as the Speakers
    window says it: names need not be unique."""
    name = memory.get_name(spk_id).casefold()
    others = sorted(memory.get_handle(other) for other in memory.speaker_ids()
                    if other != spk_id and (memory.get_name(other) or "").casefold() == name)
    if not others:
        return ""
    handles = ", ".join(f"@{handle}" for handle in others)
    return f"\nAnother speaker has this name too: {handles}." if len(others) == 1 else f"\nOther speakers have this name too: {handles}."


def edit(storage, memory, search, speaker: str, name: str | None, handle: str | None,
         add_email: str | None, remove_email: str | None) -> str:
    if name is not None:
        name = one_line(name)
        if not name:
            raise Refused("The name is empty: give the name to show.")
        if len(name) > NAME_MAX_LENGTH:
            raise Refused(f"The name is longer than {NAME_MAX_LENGTH} characters: give a shorter one.")
    with memory.lock:  # the emails are changed as they are now
        spk_id = speaker_by_handle(search, speaker)
        before = _who(memory, spk_id)
        emails = _new_emails(memory, spk_id, add_email, remove_email)
        if name is None and handle is None and emails is None:
            raise Refused("Nothing to change: give name, handle, add_email or remove_email.")
        try:
            SpeakerChanges(memory, storage).update(spk_id, name=name, handle=handle, emails=emails)
        except HandleTaken as taken:
            raise Refused(f"@{taken.handle} is taken by {memory.get_name(taken.owner_id)}: choose another handle.")
        except InvalidHandle:
            raise Refused(f"@{one_line(handle).lstrip('@')} is not a valid handle: use lowercase Latin letters, digits, dots, "
                          "hyphens and underscores, up to 32, starting with a letter or a digit.")
        except EmailTaken as taken:
            raise Refused(f"{taken.email} is used by {_who(memory, taken.owner_id)}: an email belongs to one speaker.")
        emails = memory.get_emails(spk_id)
        return (f"{before} is now {_who(memory, spk_id)}, "
                + (f"emails: {', '.join(emails)}." if emails else "no emails.")
                + (_namesakes(memory, spk_id) if name is not None else ""))


def register_speaker_tools(server: MCPServer, storage: Callable[[], TranscriptStorageService],
                           memory: Callable[[], SpeakerMemoryService], search: Callable[[], SearchService]) -> None:
    """Adds the tools to the server; storage, memory and search give the services each call uses."""

    @server.tool()
    def edit_speaker(
        speaker: Speaker,
        name: Annotated[str | None, Field(description="The new name.")] = None,
        handle: Annotated[str | None, Field(description="The new @handle; empty for the one made from the name.")] = None,
        add_email: Annotated[str | None, Field(description="An email address to add.")] = None,
        remove_email: Annotated[str | None, Field(description="An email address to remove.")] = None,
    ) -> CallToolResult:
        """Change the name, the @handle or the emails of a speaker; leave out what stays. Give name
        only to rename the person everywhere, in every recording. A new name brings a new @handle
        made from it, unless the handle was set by hand: use the one in the answer from then on.
        Emails are added and removed one at a time, the others stay. All of a call is done, or,
        when any of it is refused, nothing."""
        return answer(lambda: edit(storage(), memory(), search(), speaker, name, handle, add_email, remove_email))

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
