"""The note of a new file in the queue: written to its job, from a live
recording's start on, and the note of its recording once the transcript is
saved. Jobs and transcripts share one database file, as in the app."""

import sqlite3
import time

import pytest
from fastapi.testclient import TestClient

import app.config as config
from app.api.dependencies import get_memory_service, get_storage_service, get_transcription_queue
from app.api.main import app
from app.api.schemas import NoteChangedEvent, QueueSnapshot, RecordingFailedEvent
from app.db.migrations import LATEST
from app.models.segment import Segment
from app.models.transcript import Transcript
from app.services.app_events import AppEvents
from app.services.job_store import JobStore
from app.services.live_recording_service import LiveRecordingService, RecordingRequest
from app.services.speaker_memory_service import SpeakerMemoryService
from app.services.transcript_storage_service import NoteVersionConflict, TranscriptStorageService
from app.services.transcription_queue import TranscriptionQueue
from capture_fakes import FakeCapture
from db_releases import user_version
from queue_helpers import Runner, wait_for

DOC = {"type": "doc", "content": [
    {"type": "paragraph", "content": [{"type": "text", "text": "Decided: ship on Friday "},
                                      {"type": "timecode", "attrs": {"seconds": 75}}]},
]}
OTHER = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Later"}]}]}
EMPTY = {"type": "doc", "content": [{"type": "paragraph"}]}
ANNA = "4f9c0c1e-2a1b-4c7e-9f00-6d1a2b3c4d5e"


def _transcript():
    return Transcript(audio_path="files/meeting.wav", language="en", title="Standup", segments=[
        Segment(0.0, 2.0, "Hello", "SPEAKER_00", speaker_resolved="Alice"),
    ])


@pytest.fixture
def db(tmp_path):
    return str(tmp_path / "sonorus.db")


@pytest.fixture
def heard(db):
    events = AppEvents()
    seen: list[dict] = []
    events.subscribe(seen.append)
    return TranscriptStorageService(db_path=db, events=events), seen


@pytest.fixture
def storage(heard):
    return heard[0]


@pytest.fixture
def store(db, storage):
    return JobStore(db_path=db)


def _job(store, **kw) -> str:
    fields = dict(audio_path="/rec/a.wav", title="Standup", whisper_model="small", language="en")
    fields.update(kw)
    return store.add(**fields)["id"]


def _notes(db):
    with sqlite3.connect(db) as conn:
        return conn.execute("SELECT job_id, transcription_id FROM notes ORDER BY id").fetchall()


def _note_hits(storage, word):
    with sqlite3.connect(storage.db_path) as conn:
        return [r[0] for r in conn.execute(
            "SELECT DISTINCT transcription_id FROM search_notes WHERE search_notes MATCH ?", (word,))]


# ── Storage ───────────────────────────────────────────────────────────────────

def test_a_job_has_no_note_at_first(storage, store):
    job_id = _job(store)
    assert storage.get_job_note(job_id) is None
    assert store.get(job_id)["has_note"] is False


def test_a_job_note_is_kept_with_a_version_of_the_one_counter(storage, store):
    job_id = _job(store)
    db_id = storage.save(_transcript())
    v1 = storage.save_note(db_id, OTHER)["version"]
    saved = storage.save_job_note(job_id, DOC, writer={"kind": "editor", "name": None})
    assert saved["version"] == v1 + 1
    note = storage.get_job_note(job_id)
    assert note["content"] == DOC
    assert note["version"] == saved["version"]
    assert note["writer"] == {"kind": "editor", "name": None}
    assert note["transcript_id"] is None
    assert store.get(job_id)["has_note"] is True
    assert [j["has_note"] for j in store.list()] == [True]


def test_a_job_note_is_no_note_of_any_recording(storage, store, db):
    job_id = _job(store)
    db_id = storage.save(_transcript())
    storage.save_job_note(job_id, DOC)
    assert storage.get_note(db_id) is None
    assert storage.list_all()[0]["has_note"] is False
    assert _notes(db) == [(job_id, None)]


def test_a_job_note_write_checks_the_version(storage, store):
    job_id = _job(store)
    v1 = storage.save_job_note(job_id, DOC, expected=None)["version"]
    storage.save_job_note(job_id, OTHER, expected=v1)
    with pytest.raises(NoteVersionConflict) as refused:
        storage.save_job_note(job_id, DOC, expected=v1)
    assert refused.value.current == v1 + 1
    with pytest.raises(NoteVersionConflict):
        storage.save_job_note(_job(store), DOC, expected=5)
    assert storage.get_job_note(job_id)["content"] == OTHER


def test_deleting_a_job_note(storage, store):
    job_id = _job(store)
    v1 = storage.save_job_note(job_id, DOC)["version"]
    with pytest.raises(NoteVersionConflict):
        storage.delete_job_note(job_id, expected=v1 - 1)
    storage.delete_job_note(job_id, expected=v1)
    storage.delete_job_note(job_id)  # twice is fine
    assert storage.get_job_note(job_id) is None
    assert store.get(job_id)["has_note"] is False


def test_the_transcript_takes_the_note_of_its_job_as_it_is(storage, store, db):
    job_id = _job(store)
    version = storage.save_job_note(job_id, DOC, writer={"kind": "editor", "name": None})["version"]
    db_id = storage.save(_transcript(), job_id=job_id)
    note = storage.get_note(db_id)
    assert note["content"] == DOC
    assert note["version"] == version, "the editor's version still holds"
    assert note["writer"] == {"kind": "editor", "name": None}
    assert storage.list_all()[0]["has_note"] is True
    assert store.get(job_id) is None
    assert _notes(db) == [(job_id, db_id)]


def test_a_saved_transcript_finds_its_note_in_search(storage, store):
    job_id = _job(store)
    storage.save_job_note(job_id, DOC)
    db_id = storage.save(_transcript(), job_id=job_id)
    assert _note_hits(storage, "ship") == [db_id]


def test_a_job_note_is_not_in_search(storage, store):
    storage.save(_transcript())
    storage.save_job_note(_job(store), DOC)
    assert _note_hits(storage, "ship") == []


def test_a_write_to_the_job_after_its_transcript_was_saved_reaches_the_recording(storage, store):
    job_id = _job(store)
    v1 = storage.save_job_note(job_id, DOC)["version"]
    db_id = storage.save(_transcript(), job_id=job_id)
    # The editor's last change, sent to the job a moment too late.
    v2 = storage.save_job_note(job_id, OTHER, expected=v1)["version"]
    assert storage.get_note(db_id)["content"] == OTHER
    assert storage.get_note(db_id)["version"] == v2
    assert storage.get_job_note(job_id)["transcript_id"] == db_id
    assert _note_hits(storage, "later") == [db_id]


def test_a_transcript_saved_without_a_job_note_has_none(storage, store):
    job_id = _job(store)
    other = _job(store, title="Other")
    storage.save_job_note(other, DOC)
    db_id = storage.save(_transcript(), job_id=job_id)
    assert storage.get_note(db_id) is None
    assert storage.get_job_note(other)["transcript_id"] is None


def test_a_job_over_a_finished_recording_leaves_its_note_alone(storage, store):
    db_id = storage.save(_transcript())
    storage.save_note(db_id, DOC)
    job_id = _job(store, kind="transcribe_again", transcript_id=db_id)
    assert storage.replace(db_id, _transcript(), job_id=job_id)
    assert storage.get_note(db_id)["content"] == DOC


def test_deleting_a_job_deletes_its_note(storage, store, db):
    job_id = _job(store)
    kept = _job(store, title="Kept")
    storage.save_job_note(job_id, DOC)
    storage.save_job_note(kept, OTHER)
    assert store.delete(job_id)
    assert storage.get_job_note(job_id) is None
    assert storage.get_job_note(kept)["content"] == OTHER


def test_deleting_the_done_job_keeps_the_note_its_transcript_took(storage, store):
    job_id = _job(store)
    storage.save_job_note(job_id, DOC)
    db_id = storage.save(_transcript(), job_id=job_id)
    store.delete(job_id)  # the queue deletes a done job once more
    assert storage.get_note(db_id)["content"] == DOC


def test_clearing_the_queue_deletes_the_job_notes_only(storage, store, db):
    db_id = storage.save(_transcript())
    storage.save_note(db_id, OTHER)
    storage.save_job_note(_job(store), DOC)
    store.clear()
    assert _notes(db) == [(None, db_id)]


def test_rewriting_mentions_reaches_a_job_note(storage, store):
    job_id = _job(store)
    doc = {"type": "doc", "content": [{"type": "paragraph", "content": [
        {"type": "mention", "attrs": {"kind": "speaker", "id": ANNA, "label": "Anna"}}]}]}
    version = storage.save_job_note(job_id, doc)["version"]
    assert storage.rewrite_note_mentions(ANNA, name="Anna") == 1
    note = storage.get_job_note(job_id)
    assert note["content"]["content"][0]["content"] == [{"type": "text", "text": "Anna"}]
    assert note["version"] == version


def test_notes_get_their_job_column(db, tmp_path):
    TranscriptStorageService(db_path=db)
    assert user_version(db) == LATEST
    with sqlite3.connect(db) as conn:
        cols = {r[1] for r in conn.execute("PRAGMA table_info(notes)")}
        assert "job_id" in cols
        conn.execute("INSERT INTO notes (job_id, content, created_at, updated_at) VALUES ('j', '{}', 'x', 'x')")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO notes (job_id, content, created_at, updated_at) VALUES ('j', '{}', 'x', 'x')")
        # Transcript notes, none with a job, are not in each other's way.
        conn.execute("INSERT INTO notes (content, created_at, updated_at) VALUES ('{}', 'x', 'x')")
        conn.execute("INSERT INTO notes (content, created_at, updated_at) VALUES ('{}', 'x', 'x')")


def test_a_database_before_job_notes_keeps_its_notes(tmp_path):
    db = str(tmp_path / "old.db")
    svc = TranscriptStorageService(db_path=db)
    db_id = svc.save(_transcript())
    svc.save_note(db_id, DOC)
    with sqlite3.connect(db) as conn:
        conn.execute("DROP INDEX idx_notes_job")
        conn.execute("ALTER TABLE notes DROP COLUMN job_id")
        conn.execute(f"PRAGMA user_version = {LATEST - 1}")
    svc = TranscriptStorageService(db_path=db)
    assert user_version(db) == LATEST
    assert svc.get_note(db_id)["content"] == DOC


# ── Events ────────────────────────────────────────────────────────────────────

def test_a_job_note_write_is_announced_with_the_job(heard, store):
    storage, seen = heard
    job_id = _job(store)
    v1 = storage.save_job_note(job_id, DOC, writer={"kind": "editor", "name": None})["version"]
    storage.delete_job_note(job_id)
    assert seen == [
        {"type": "note_changed", "transcript_id": None, "job_id": job_id, "version": v1,
         "writer": {"kind": "editor", "name": None}},
        {"type": "note_changed", "transcript_id": None, "job_id": job_id, "version": None,
         "writer": {"kind": "api", "name": None}},
    ]
    for event in seen:
        NoteChangedEvent.model_validate(event)


def test_the_note_taken_by_a_transcript_is_announced_with_both_and_the_same_version(heard, store):
    storage, seen = heard
    job_id = _job(store)
    version = storage.save_job_note(job_id, DOC, writer={"kind": "editor", "name": None})["version"]
    seen.clear()
    db_id = storage.save(_transcript(), job_id=job_id)
    assert seen == [{"type": "note_changed", "transcript_id": db_id, "job_id": job_id, "version": version,
                     "writer": {"kind": "editor", "name": None}}]


def test_a_transcript_note_with_a_job_behind_it_is_announced_with_both(heard, store):
    storage, seen = heard
    job_id = _job(store)
    storage.save_job_note(job_id, DOC)
    db_id = storage.save(_transcript(), job_id=job_id)
    seen.clear()
    version = storage.save_note(db_id, OTHER)["version"]
    assert seen[-1]["transcript_id"] == db_id
    assert seen[-1]["job_id"] == job_id
    assert seen[-1]["version"] == version


def test_a_transcript_without_a_job_note_announces_nothing_as_it_is_saved(heard, store):
    storage, seen = heard
    storage.save(_transcript(), job_id=_job(store))
    assert seen == []


# ── A recording that has no audio ─────────────────────────────────────────────

def test_a_lost_recording_with_a_note_is_kept_without_audio(heard, store, tmp_path):
    storage, seen = heard
    job_id = "live-1"
    version = storage.save_job_note(job_id, DOC)["version"]
    seen.clear()
    db_id = storage.save_lost_recording(job_id, title="Standup", audio_path=str(tmp_path / "none.wav"),
                                        started_at="2026-12-22T10:00:00+01:00", ended_at="2026-12-22T10:30:00+01:00")
    [item] = storage.list_all()
    assert item["id"] == db_id
    assert item["title"] == "Standup"
    assert item["has_note"] is True
    assert item["has_speech"] is False
    assert item["started_at"] == "2026-12-22T10:00:00+01:00"
    assert item["ended_at"] == "2026-12-22T10:30:00+01:00"
    assert storage.get_note(db_id)["content"] == DOC
    assert storage.get_note(db_id)["version"] == version
    assert storage.load(db_id).segments == []
    assert seen[-1]["transcript_id"] == db_id


@pytest.mark.parametrize("note", [None, EMPTY])
def test_a_lost_recording_without_a_note_leaves_nothing(storage, tmp_path, db, note):
    if note is not None:
        storage.save_job_note("live-1", note)
    assert storage.save_lost_recording("live-1", title="Standup", audio_path=str(tmp_path / "x.wav")) is None
    assert storage.list_all() == []
    assert _notes(db) == []


def test_a_lost_recording_is_kept_once(storage, tmp_path):
    storage.save_job_note("live-1", DOC)
    first = storage.save_lost_recording("live-1", title="Standup", audio_path=str(tmp_path / "x.wav"))
    assert storage.save_lost_recording("live-1", title="Standup", audio_path=str(tmp_path / "x.wav")) is None
    assert [i["id"] for i in storage.list_all()] == [first]


def test_notes_left_by_a_backend_that_went_down_become_recordings(storage, store, tmp_path):
    waiting = _job(store)
    storage.save_job_note(waiting, OTHER)
    storage.save_job_note("live-gone", DOC)
    kept = storage.keep_orphaned_job_notes(recordings_dir=tmp_path)
    [item] = storage.list_all()
    assert kept == [item["id"]]
    assert storage.get_note(item["id"])["content"] == DOC
    assert item["title"], "named after when the note was begun"
    assert storage.get_job_note(waiting)["transcript_id"] is None, "a job still queued keeps its note"
    assert storage.keep_orphaned_job_notes(recordings_dir=tmp_path) == []


# ── Live recording ────────────────────────────────────────────────────────────

@pytest.fixture
def live(db, storage, tmp_path):
    queue = TranscriptionQueue(JobStore(db_path=db), run_job=lambda *a: 1, recordings_dir=tmp_path)
    events = []
    queue.subscribe(events.append)
    capture = FakeCapture(tmp_path)
    svc = LiveRecordingService(capture, queue, poll_interval=0.01, storage=storage, recordings_dir=tmp_path)
    yield svc, queue, capture, events
    svc.shutdown()


def _request():
    return RecordingRequest(mic=True, mic_device=None, system=False, system_source=None,
                            title="Standup", whisper_model="small", language="en")


def _wait_idle(service):
    deadline = time.time() + 5
    while service.is_recording() and time.time() < deadline:
        time.sleep(0.01)
    assert not service.is_recording()


def test_the_queued_recording_keeps_the_note_written_while_it_recorded(live, storage):
    svc, queue, _, _ = live
    job_id = svc.start(_request())["job_id"]
    assert queue.recording_job_id() == job_id
    storage.save_job_note(job_id, DOC)
    svc.stop()
    _wait_idle(svc)
    [job] = queue.snapshot()["jobs"]
    assert job["id"] == job_id
    assert job["has_note"] is True
    assert queue.recording_job_id() is None
    QueueSnapshot.model_validate(queue.snapshot())


def test_a_recording_that_failed_keeps_its_note_as_a_recording_without_audio(live, storage):
    svc, queue, capture, events = live
    job_id = svc.start(_request())["job_id"]
    storage.save_job_note(job_id, DOC)
    capture.fail_stop = RuntimeError("No audio was captured from the microphone.")
    svc.stop()
    _wait_idle(svc)
    [item] = storage.list_all()
    assert item["title"] == "Standup"
    assert item["started_at"] and item["ended_at"]
    assert storage.get_note(item["id"])["content"] == DOC
    [failed] = [e for e in events if e["type"] == "recording_failed"]
    assert failed["transcript_id"] == item["id"]
    RecordingFailedEvent.model_validate(failed)
    assert queue.snapshot()["jobs"] == []


def test_a_recording_that_failed_without_a_note_says_no_recording(live, storage):
    svc, _, capture, events = live
    svc.start(_request())
    capture.fail_stop = RuntimeError("boom")
    svc.stop()
    _wait_idle(svc)
    [failed] = [e for e in events if e["type"] == "recording_failed"]
    assert failed["transcript_id"] is None
    assert storage.list_all() == []


def test_a_start_that_failed_keeps_a_note_begun_while_starting(live, storage, monkeypatch):
    svc, queue, capture, _ = live
    started = queue.recording_started

    def _note_then_fail(state):
        started(state)
        storage.save_job_note(state["job_id"], DOC)
        capture.fail_start["mic"] = RuntimeError("mic is busy")

    monkeypatch.setattr(queue, "recording_started", _note_then_fail)
    with pytest.raises(RuntimeError, match="mic is busy"):
        svc.start(_request())
    [item] = storage.list_all()
    assert item["title"] == "Standup"
    assert storage.get_note(item["id"])["content"] == DOC


def test_a_backend_going_down_mid_recording_keeps_the_note(live, storage):
    svc, _, _, _ = live
    job_id = svc.start(_request())["job_id"]
    storage.save_job_note(job_id, DOC)
    svc.shutdown()
    [item] = storage.list_all()
    assert item["title"] == "Standup"
    assert item["started_at"]
    assert storage.get_note(item["id"])["content"] == DOC


# ── API ───────────────────────────────────────────────────────────────────────

@pytest.fixture
def api(db, storage, tmp_path):
    saved = config.RECORDINGS_DIR
    config.RECORDINGS_DIR = tmp_path / "recordings"
    runner = Runner()
    queue = TranscriptionQueue(JobStore(db_path=db), runner, recordings_dir=config.RECORDINGS_DIR)
    queue.start_worker()
    queue.pause()
    app.dependency_overrides[get_transcription_queue] = lambda: queue
    app.dependency_overrides[get_storage_service] = lambda: storage
    app.dependency_overrides[get_memory_service] = lambda: SpeakerMemoryService(db_path=db)
    yield TestClient(app), queue, runner
    queue.stop_worker()
    app.dependency_overrides.clear()
    config.RECORDINGS_DIR = saved


def _queued(queue, **kw) -> str:
    fields = dict(audio_path="/rec/a.wav", title="Standup", whisper_model="small", language="en")
    fields.update(kw)
    return queue.add(**fields)["id"]


def test_get_the_note_of_a_job_without_one_is_null(api):
    client, queue, _ = api
    r = client.get(f"/queue/jobs/{_queued(queue)}/note")
    assert r.status_code == 200
    assert r.json() == {"content": None, "updated_at": None, "version": None, "writer": None}


def test_put_get_and_delete_the_note_of_a_job(api):
    client, queue, _ = api
    job_id = _queued(queue)
    r = client.put(f"/queue/jobs/{job_id}/note",
                   json={"content": DOC, "version": None, "writer": {"kind": "editor"}})
    assert r.status_code == 200
    version = r.json()["version"]
    got = client.get(f"/queue/jobs/{job_id}/note").json()
    assert got["content"] == DOC
    assert got["version"] == version
    assert queue.snapshot()["jobs"][0]["has_note"] is True
    assert client.get("/queue").json()["jobs"][0]["has_note"] is True
    r = client.put(f"/queue/jobs/{job_id}/note", json={"content": OTHER, "version": version - 1})
    assert r.status_code == 409
    assert r.json()["code"] == "note_version_conflict"
    assert r.json()["version"] == version
    assert client.delete(f"/queue/jobs/{job_id}/note", params={"version": version}).status_code == 204
    assert client.get(f"/queue/jobs/{job_id}/note").json()["content"] is None


def test_the_note_of_the_live_recording_can_be_written_before_its_job_exists(api):
    client, queue, _ = api
    queue.recording_started({"phase": "live", "title": "Standup", "started_at": 1.0, "job_id": "live-1",
                             "live": None, "mic": {"on": True, "device": None, "available": True},
                             "system": {"on": False, "device": None, "available": True}})
    r = client.put("/queue/jobs/live-1/note", json={"content": DOC, "version": None})
    assert r.status_code == 200
    assert client.get("/queue/jobs/live-1/note").json()["content"] == DOC
    queue.recording_stopped()


@pytest.mark.parametrize("method", ["get", "put", "delete"])
def test_the_note_of_an_unknown_job_is_404(api, method):
    client, _, _ = api
    kwargs = {"json": {"content": DOC}} if method == "put" else {}
    assert getattr(client, method)("/queue/jobs/nope/note", **kwargs).status_code == 404


def test_a_job_over_a_finished_recording_has_no_note_of_its_own(api, storage):
    client, queue, _ = api
    db_id = storage.save(_transcript())
    job_id = _queued(queue, kind="transcribe_again", transcript_id=db_id)
    r = client.put(f"/queue/jobs/{job_id}/note", json={"content": DOC})
    assert r.status_code == 409
    assert r.json()["code"] == "job_has_recording"
    assert r.json()["transcript_id"] == db_id


def test_removing_a_job_through_the_api_removes_its_note(api, storage):
    client, queue, _ = api
    one, two = _queued(queue), _queued(queue, title="Two")
    three = _queued(queue, title="Three")
    for job_id in (one, two, three):
        storage.save_job_note(job_id, DOC)
    assert client.delete(f"/queue/jobs/{one}").status_code == 200
    assert client.post("/queue/jobs/delete", json={"ids": [two]}).status_code == 200
    assert storage.get_job_note(one) is None
    assert storage.get_job_note(two) is None
    assert storage.get_job_note(three)["content"] == DOC
    assert client.get(f"/queue/jobs/{one}/note").status_code == 404


def test_a_failed_job_keeps_its_note_through_retry(api, storage):
    client, queue, runner = api
    job_id = _queued(queue)
    storage.save_job_note(job_id, DOC)
    runner.outcomes["Standup"] = RuntimeError("boom")
    queue.start()
    wait_for(lambda: queue.get(job_id)["status"] == "failed")
    queue.pause()
    r = client.put(f"/queue/jobs/{job_id}/note", json={"content": OTHER})
    assert r.status_code == 200
    queue.retry(job_id)  # the route's model check is not what this is about
    assert storage.get_job_note(job_id)["content"] == OTHER


def test_the_note_of_a_job_still_answers_once_its_transcript_has_it(api, storage):
    client, queue, _ = api
    job_id = _queued(queue)
    storage.save_job_note(job_id, DOC)
    db_id = storage.save(_transcript(), job_id=job_id)
    r = client.put(f"/queue/jobs/{job_id}/note", json={"content": OTHER})
    assert r.status_code == 200
    assert client.get(f"/transcripts/{db_id}/note").json()["content"] == OTHER
