"""Changes of who a speaker is, for whoever asks for them: the routes of the UI
(app/api/routers/speakers.py) and the tools of agents (app/mcp/speaker_tools.py).
Each is announced once, after all of it is written, as speaker_changed
(app/services/app_events.py), so the window follows the ones it did not make.

Announced here and not by SpeakerMemoryService: a running job has a memory of
its own in another process, and one change is several writes of memory."""
from app.services.speaker_memory_service import SpeakerMemoryService
from app.services.transcript_storage_service import TranscriptStorageService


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
