"""SpeakerChanges.update(): the one place a speaker's name, handle, emails and
colour are changed, for the API and for agents. What each change does is tested
through the routes (test_speaker_handles_api.py, test_speaker_emails.py); here,
that a change is whole and announced once."""
import numpy as np
import pytest

from app.models.segment import Segment
from app.models.transcript import Transcript
from app.services.app_events import AppEvents
from app.services.speaker_changes import SpeakerChanges
from app.services.speaker_memory_service import (
    EmailTaken, HandleNeedsName, HandleTaken, InvalidEmail, InvalidHandle, SpeakerMemoryService,
)
from app.services.transcript_storage_service import TranscriptStorageService


@pytest.fixture
def seen():
    return []


@pytest.fixture
def memory(tmp_path):
    return SpeakerMemoryService(db_path=str(tmp_path / "t.db"))


@pytest.fixture
def changes(memory, seen):
    bus = AppEvents()
    bus.subscribe(seen.append)
    return SpeakerChanges(memory, TranscriptStorageService(db_path=memory.db_path, events=bus))


@pytest.fixture
def anna(memory):
    spk = memory.create_named_speaker("Anna")
    memory.set_emails(spk, ["anna@example.com"])
    return spk


def _state(memory, spk):
    fresh = SpeakerMemoryService(db_path=memory.db_path)
    return (fresh.get_name(spk), fresh.get_handle(spk), fresh.is_handle_manual(spk), fresh.get_emails(spk),
            fresh.get_color_index(spk))


def test_everything_at_once_is_one_change(changes, memory, anna, seen):
    changes.update(anna, name="Anna Kern", handle="ak", emails=["a@k.io"], color_index=4)
    assert _state(memory, anna) == ("Anna Kern", "ak", True, ["a@k.io"], 4)
    assert seen == [{"type": "speaker_changed", "speaker_id": anna}]


@pytest.mark.parametrize("bad, error", [
    ({"handle": "ivan"}, HandleTaken), ({"handle": "no spaces"}, InvalidHandle),
    ({"emails": ["ivan@example.com"]}, EmailTaken), ({"emails": ["nobody"]}, InvalidEmail),
])
def test_a_refusal_changes_and_announces_nothing(changes, memory, anna, seen, bad, error):
    ivan = memory.create_named_speaker("Ivan")
    memory.set_emails(ivan, ["ivan@example.com"])
    before = _state(memory, anna)
    good = {"name": "Anna Kern", "handle": "ak", "emails": ["a@k.io"], "color_index": 4}
    with pytest.raises(error):
        changes.update(anna, **{**good, **bad})
    assert _state(memory, anna) == before
    assert memory.get_name(anna) == "Anna"
    assert seen == []


def test_a_handle_needs_a_name(changes, memory, seen):
    spk = "3b0f6c8e-1a2d-4c5e-9f00-000000000001"
    memory.update_embedding(spk, np.ones(3, dtype=np.float32))
    memory.save()
    with pytest.raises(HandleNeedsName):
        changes.update(spk, handle="", color_index=2)
    assert seen == []


def test_naming_a_voice_gives_it_a_profile(changes, memory):
    spk = "3b0f6c8e-1a2d-4c5e-9f00-000000000002"
    changes.storage.save(Transcript(audio_path="a.wav", language="en", segments=[
        Segment(0.0, 1.0, "Hi", "SPEAKER_00", speaker_resolved=spk, embedding=np.array([1, 0, 0], dtype=np.float32))]))
    changes.update(spk, name="Olga")
    assert spk in SpeakerMemoryService(db_path=memory.db_path).known_speakers


def test_a_mention_is_found_by_the_new_name(changes, anna):
    storage = changes.storage
    db_id = storage.save(Transcript(audio_path="a.wav", language="en", segments=[Segment(0.0, 1.0, "Hi", "SPEAKER_00")]))
    storage.save_note(db_id, {"type": "doc", "content": [{"type": "paragraph", "content": [
        {"type": "mention", "attrs": {"id": anna, "label": "Anna"}}]}]})
    changes.update(anna, name="Renata")
    from app.services.search_service import SearchService
    found = SearchService(storage, changes.memory).search("Renata")
    assert [r["recording_id"] for r in found["recordings"]] == [db_id]
