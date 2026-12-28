"""Changes of who a speaker is, for whoever asks for them: the routes of the UI
(app/api/routers/speakers.py) and the tools of agents (app/mcp/speaker_tools.py).
Each is announced once, after all of it is written, as speaker_changed
(app/services/app_events.py), so the window follows the ones it did not make.

Announced here and not by SpeakerMemoryService: a running job has a memory of
its own in another process, and one change is several writes of memory."""
from app.services.commit_service import CommitService
from app.services.speaker_memory_service import HandleNeedsName, SpeakerMemoryService
from app.services.transcript_storage_service import TranscriptStorageService

# Characters of a name.
NAME_MAX_LENGTH = 128


class SpeakerChanges:
    def __init__(self, memory: SpeakerMemoryService, storage: TranscriptStorageService):
        self.memory = memory
        self.storage = storage
        self.events = storage.events

    def _announce(self, spk_id: str) -> None:
        self.events.publish({"type": "speaker_changed", "speaker_id": spk_id})

    def set_photo(self, spk_id: str, data: bytes, mime: str) -> None:
        """As SpeakerMemoryService.set_photo(), with its refusals."""
        self.memory.set_photo(spk_id, data, mime)
        self._announce(spk_id)

    def remove_photo(self, spk_id: str) -> None:
        self.memory.remove_photo(spk_id)
        self._announce(spk_id)

    def update(self, spk_id: str, *, name: str | None = None, handle: str | None = None,
               emails: list[str] | None = None, color_index: int | None = None) -> None:
        """Change what is given of a speaker, all of it or nothing: everything is
        checked before anything is written, and no other change of the speakers
        lands in between. handle: one set by hand, or "" (or spaces) for the one
        made from the name. emails: every address, replacing the list.
        Raises the handle and email errors of SpeakerMemoryService."""
        memory = self.memory
        with memory.lock:
            named = bool(name or memory.get_name(spk_id))
            by_hand = bool(handle and handle.strip())
            if emails is not None:
                emails = memory.check_emails(spk_id, emails, named=named)
            if by_hand:
                memory.check_handle(handle, exclude_id=spk_id)
            if handle is not None and not named:
                raise HandleNeedsName("Only a speaker with a name has a handle")
            if name is not None:
                memory.set_name(spk_id, name)
                memory.save_names_only()
                self.storage.reindex_notes_mentioning(spk_id)
                # A voice no job recognized has segments but no profile: naming it
                # must make it recognizable, as naming it in the editor does.
                CommitService(memory, self.storage).commit_speaker(spk_id)
            if handle is not None:
                memory.set_handle(spk_id, handle if by_hand else None)
            if emails is not None:
                memory.set_emails(spk_id, emails)
            if color_index is not None:
                memory.set_color(spk_id, color_index)
        self._announce(spk_id)
