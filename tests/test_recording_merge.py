"""Merging two recordings into one: POST /transcripts/merge, the storage's
merge() and the audio join. The earlier recording stays and the later one's
transcript, highlights, note, matches and event follow it, shifted by the
length of the earlier audio; nothing changes when anything fails."""
import json
import shutil
import sqlite3
import subprocess
import wave
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

import app.config as config
from app.api.dependencies import get_memory_service, get_storage_service, get_transcription_queue
from app.api.main import app
from app.api.refusals import Refusal
from app.api.routers.transcripts import _refuse_if_busy
from app.models.segment import Segment
from app.models.transcript import Transcript
from app.services import audio_merge, recording_merge
from app.services.audio_store import levels_path
from app.services.commit_service import CommitService
from app.services.search_query import parse_query
from app.services.speaker_memory_service import SpeakerMemoryService
from app.services.transcript_storage_service import TranscriptStorageService
from app.services.transcription_queue import TranscriptBusy

ALICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
BOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
CAROL = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


def _emb(*v):
    return np.array(v, dtype=np.float32)


def _note(*paragraphs):
    return {"type": "doc", "content": [
        {"type": "paragraph", "content": [{"type": "text", "text": text}]} for text in paragraphs
    ]}


@pytest.fixture
def db(tmp_path):
    return str(tmp_path / "t.db")


@pytest.fixture
def storage(db):
    return TranscriptStorageService(db_path=db)


@pytest.fixture
def recordings_dir(tmp_path, monkeypatch):
    d = tmp_path / "recordings"
    d.mkdir()
    monkeypatch.setattr(config, "RECORDINGS_DIR", d)
    return d


def _save(storage, audio, segments, title=None, started_at=None, ended_at=None, diarized=True, matches=None):
    t = Transcript(audio_path=str(audio), language="en", title=title, segments=segments, diarized=diarized,
                   match_scores=matches or {})
    return storage.save(t, started_at=started_at, ended_at=ended_at)


def _two(storage, tmp_path):
    early = _save(storage, tmp_path / "a.wav", [
        Segment(0.0, 2.0, "first part one", "SPEAKER_00", speaker_resolved=ALICE, embedding=_emb(1, 0, 0)),
        Segment(2.0, 4.0, "first part two", "SPEAKER_01", speaker_resolved=BOB, embedding=_emb(0, 1, 0)),
    ], title="Planning call", started_at="2026-12-21T10:00:00+01:00", ended_at="2026-12-21T10:30:00+01:00")
    late = _save(storage, tmp_path / "b.wav", [
        Segment(0.5, 3.0, "second part one", "SPEAKER_00", speaker_resolved=ALICE, embedding=_emb(0.9, 0.1, 0)),
        Segment(3.0, 5.0, "second part two", "SPEAKER_01", speaker_resolved=CAROL, embedding=_emb(0, 0, 1)),
    ], title="Planning call 2", started_at="2026-12-21T10:35:00+01:00", ended_at="2026-12-21T10:50:00+01:00")
    return early, late


def _row(db, db_id, columns):
    conn = sqlite3.connect(db)
    try:
        return conn.execute(f"SELECT {columns} FROM transcriptions WHERE id = ?", (db_id,)).fetchone()
    finally:
        conn.close()


# ── TranscriptStorageService.merge() ─────────────────────────────────────────

def test_the_later_segments_follow_the_earlier_shifted_by_its_length(storage, tmp_path):
    early, late = _two(storage, tmp_path)
    storage.merge(early, late, str(tmp_path / "m.flac"), 600.0)

    t = storage.load(early)
    assert [(s.start, s.end, s.text, s.speaker_resolved) for s in t.segments] == [
        (0.0, 2.0, "first part one", ALICE),
        (2.0, 4.0, "first part two", BOB),
        (600.5, 603.0, "second part one", ALICE),
        (603.0, 605.0, "second part two", CAROL),
    ]
    assert t.audio_path == str(tmp_path / "m.flac")
    with pytest.raises(ValueError):
        storage.load(late)


def test_corrections_by_hand_stay_with_their_segments(storage, tmp_path):
    early, late = _two(storage, tmp_path)
    storage.update_segment_text(late, 0.5, 3.0, "second part edited")
    storage.set_segments_speaker(late, [(3.0, 5.0)], ALICE)
    storage.merge(early, late, "m.flac", 100.0)

    segs = storage.load(early).segments
    assert (segs[2].text, segs[2].text_auto) == ("second part edited", "second part one")
    assert (segs[3].speaker_resolved, segs[3].speaker_edited) == (ALICE, True)


def test_raw_labels_of_the_later_part_do_not_join_those_of_the_earlier(storage, tmp_path):
    early = _save(storage, tmp_path / "a.wav", [
        Segment(0.0, 1.0, "a", "SPEAKER_00"), Segment(1.0, 2.0, "b", "SPEAKER_01"),
    ])
    late = _save(storage, tmp_path / "b.wav", [
        Segment(0.0, 1.0, "c", "SPEAKER_01"), Segment(1.0, 2.0, "d", "SPEAKER_00"),
    ])
    storage.merge(early, late, "m.flac", 10.0)

    assert [s.speaker_raw for s in storage.load(early).segments] == ["SPEAKER_00", "SPEAKER_01", "SPEAKER_03", "SPEAKER_02"]


def test_highlights_of_both_parts_stay_on_their_words(storage, tmp_path):
    early, late = _two(storage, tmp_path)
    storage.add_highlight(early, (0.0, 1), (0.0, 2))
    storage.add_highlight(late, (3.0, 0), (3.0, 1))
    storage.merge(early, late, "m.flac", 100.0)

    pieces = [h["pieces"] for h in storage.highlights(early)]
    assert pieces == [
        [{"segment_start": 0.0, "first_word": 1, "last_word": 2}],
        [{"segment_start": 103.0, "first_word": 0, "last_word": 1}],
    ]


def test_the_earlier_keeps_its_title_start_and_language_and_takes_the_later_end(storage, db, tmp_path):
    early, late = _two(storage, tmp_path)
    storage.merge(early, late, "m.flac", 100.0)
    assert _row(db, early, "title, started_at, ended_at, language, opened") == (
        "Planning call", "2026-12-21T10:00:00+01:00", "2026-12-21T10:50:00+01:00", "en", 1)


def test_a_recording_titled_by_its_file_keeps_that_title(storage, tmp_path):
    early = _save(storage, tmp_path / "Board meeting.m4a", [Segment(0.0, 1.0, "a", "SPEAKER_00")])
    late = _save(storage, tmp_path / "b.wav", [Segment(0.0, 1.0, "b", "SPEAKER_00")])
    storage.merge(early, late, str(tmp_path / "sonorus-merged-x.flac"), 5.0)
    assert [r["title"] for r in storage.list_all()] == ["Board meeting"]


def test_an_import_without_an_end_leaves_none(storage, db, tmp_path):
    early = _save(storage, tmp_path / "a.wav", [Segment(0.0, 1.0, "a", "SPEAKER_00")],
                  started_at="2026-12-21T10:00:00+01:00", ended_at="2026-12-21T10:30:00+01:00")
    late = _save(storage, tmp_path / "b.wav", [Segment(0.0, 1.0, "b", "SPEAKER_00")])
    storage.merge(early, late, "m.flac", 5.0)
    assert _row(db, early, "started_at, ended_at") == ("2026-12-21T10:00:00+01:00", None)


@pytest.mark.parametrize("pinned, expected", [
    ((), None), (("early",), "early"), (("late",), "late"), (("early", "late"), "top"),
])
def test_the_merged_recording_is_pinned_if_either_was_at_the_higher_place(storage, db, tmp_path, pinned, expected):
    other = _save(storage, tmp_path / "o.wav", [Segment(0.0, 1.0, "o", "SPEAKER_00")])
    early, late = _two(storage, tmp_path)
    ids = {"early": early, "late": late}
    storage.set_pinned_many([other], True)
    storage.set_pinned_many([ids[name] for name in pinned], True)
    if len(pinned) == 2:
        storage.set_pin_order([late, other, early])
    places = {r["id"]: r["pinned"] for r in storage.list_all()}

    storage.merge(early, late, "m.flac", 10.0)

    pin = _row(db, early, "pin_position")[0]
    if expected is None:
        assert pin is None
    elif expected == "top":
        assert pin == places[late] and pin < places[other]
    else:
        assert pin == places[ids[expected]]


def test_notes_follow_one_another_with_an_empty_paragraph_between(storage, tmp_path):
    early, late = _two(storage, tmp_path)
    storage.save_note(early, _note("Agenda"))
    storage.save_note(late, _note("Decisions", "Next steps"))
    before = storage.get_note(early)["version"]
    storage.merge(early, late, "m.flac", 10.0)

    note = storage.get_note(early)
    assert note["content"] == {"type": "doc", "content": [
        *_note("Agenda")["content"], {"type": "paragraph"}, *_note("Decisions", "Next steps")["content"],
    ]}
    assert note["version"] > before
    assert storage.get_note(late) is None


@pytest.mark.parametrize("which", ["early", "late"])
def test_a_single_note_goes_over_as_it_is(storage, tmp_path, which):
    early, late = _two(storage, tmp_path)
    storage.save_note(early if which == "early" else late, _note("Only one"))
    storage.merge(early, late, "m.flac", 10.0)
    assert storage.get_note(early)["content"] == _note("Only one")


def test_without_notes_there_is_none(storage, tmp_path):
    early, late = _two(storage, tmp_path)
    storage.merge(early, late, "m.flac", 10.0)
    assert storage.get_note(early) is None


def _event(title):
    return {"calendar_id": "c", "calendar_name": "Work", "uid": title, "start": "2026-12-21T09:00:00Z",
            "end": "2026-12-21T10:00:00Z", "title": title, "organizer": None, "attendees": []}


@pytest.mark.parametrize("events, expected", [
    ({"early": "Sync", "late": "Other"}, "Sync"), ({"late": "Other"}, "Other"), ({}, None),
])
def test_the_event_is_the_earlier_one_else_the_later(storage, tmp_path, events, expected):
    early, late = _two(storage, tmp_path)
    ids = {"early": early, "late": late}
    for name, title in events.items():
        storage.set_event(ids[name], _event(title))
    storage.merge(early, late, "m.flac", 10.0)
    event = storage.get_event(early)
    assert (event["title"] if event else None) == expected
    assert storage.get_event(late) is None


def test_matches_join_and_a_possible_match_stays_possible(storage, tmp_path):
    early = _save(storage, tmp_path / "a.wav", [
        Segment(0.0, 1.0, "a", "SPEAKER_00", speaker_resolved=ALICE),
        Segment(1.0, 2.0, "b", "SPEAKER_01", speaker_resolved=BOB),
    ], matches={ALICE: 0.9, BOB: 0.8})
    late = _save(storage, tmp_path / "b.wav", [
        Segment(0.0, 1.0, "c", "SPEAKER_00", speaker_resolved=ALICE),
        Segment(1.0, 2.0, "d", "SPEAKER_01", speaker_resolved=BOB),
        Segment(2.0, 3.0, "e", "SPEAKER_02", speaker_resolved=CAROL),
    ], matches={ALICE: 0.62, BOB: 0.85, CAROL: 0.65})
    storage.set_match_confirmed(late, CAROL, True)
    storage.merge(early, late, "m.flac", 10.0)

    assert storage.speaker_matches(early) == {
        ALICE: {"score": 0.62, "confirmed": False},
        BOB: {"score": 0.85, "confirmed": False},
        CAROL: {"score": 0.65, "confirmed": True},
    }
    assert storage.matches_of_speaker(ALICE) == {early: {"score": 0.62, "confirmed": False}}


def test_a_match_confirmed_in_one_part_is_confirmed(storage, tmp_path):
    early = _save(storage, tmp_path / "a.wav", [Segment(0.0, 1.0, "a", "SPEAKER_00", speaker_resolved=ALICE)],
                  matches={ALICE: 0.62})
    late = _save(storage, tmp_path / "b.wav", [Segment(0.0, 1.0, "c", "SPEAKER_00", speaker_resolved=ALICE)],
                 matches={ALICE: 0.9})
    storage.set_match_confirmed(early, ALICE, True)
    storage.merge(early, late, "m.flac", 10.0)
    assert storage.speaker_matches(early) == {ALICE: {"score": 0.9, "confirmed": True}}


def test_merge_returns_the_speakers_of_both_parts_and_their_audio(storage, tmp_path):
    early, late = _two(storage, tmp_path)
    merged = storage.merge(early, late, "m.flac", 10.0)
    assert merged == {"speakers": {ALICE, BOB, CAROL}, "audio_files": [str(tmp_path / "a.wav"), str(tmp_path / "b.wav")]}


def _found(db, query):
    match = parse_query(query).match
    conn = sqlite3.connect(db)
    try:
        rows = [("segment", tid) for (tid,) in conn.execute(
            "SELECT s.transcription_id FROM search_segments f JOIN segments s ON s.id = f.rowid "
            "WHERE search_segments MATCH ?", (match,))]
        rows += [("title", tid) for (tid,) in conn.execute(
            "SELECT rowid FROM search_titles WHERE search_titles MATCH ?", (match,))]
        rows += [("note", tid) for (tid,) in conn.execute(
            "SELECT transcription_id FROM search_notes WHERE search_notes MATCH ?", (match,))]
    finally:
        conn.close()
    return set(rows)


def test_the_index_finds_both_parts_in_the_merged_recording_and_nothing_of_the_later(storage, db, tmp_path):
    early, late = _two(storage, tmp_path)
    storage.save_note(late, _note("budget decided"))
    storage.merge(early, late, "m.flac", 10.0)

    assert _found(db, "second") == {("segment", early)}
    assert _found(db, "budget") == {("note", early)}
    assert _found(db, "Planning") == {("title", early)}


# ── The audio ─────────────────────────────────────────────────────────────────

def _tone(path: Path, seconds: float, rate: int, codec_args=()):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
                    "-ar", str(rate), *codec_args, str(path)], check=True)


@needs_ffmpeg
def test_join_audio_puts_the_parts_one_after_another_and_gives_the_exact_offset(tmp_path):
    first, second = tmp_path / "a.wav", tmp_path / "b.mp3"
    _tone(first, 1.5, 48000)
    _tone(second, 2.0, 22050)

    path, offset = audio_merge.join_audio(str(first), str(second), tmp_path / "recordings")

    assert Path(path).parent == tmp_path / "recordings" and Path(path).suffix == ".flac"
    assert offset == pytest.approx(1.5, abs=1e-3)
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", "48000", "-"],
                         check=True, capture_output=True).stdout
    assert len(out) / 2 / 48000 == pytest.approx(3.5, abs=0.06)
    assert [p.name for p in (tmp_path / "recordings").iterdir()] == [Path(path).name]


@needs_ffmpeg
def test_join_audio_leaves_nothing_behind_when_a_part_cannot_be_read(tmp_path):
    first, second = tmp_path / "a.wav", tmp_path / "b.wav"
    _tone(first, 1.0, 48000)
    second.write_bytes(b"not audio")
    with pytest.raises(audio_merge.AudioMergeError):
        audio_merge.join_audio(str(first), str(second), tmp_path / "recordings")
    assert list((tmp_path / "recordings").glob("*")) == []


# ── POST /transcripts/merge ───────────────────────────────────────────────────

@pytest.fixture
def client(tmp_path, recordings_dir):
    transcript_db = str(tmp_path / "transcripts.db")
    memory_db = str(tmp_path / "memory.db")
    app.dependency_overrides[get_storage_service] = lambda: TranscriptStorageService(db_path=transcript_db)
    app.dependency_overrides[get_memory_service] = lambda: SpeakerMemoryService(db_path=memory_db)
    yield TestClient(app)
    app.dependency_overrides.pop(get_storage_service, None)
    app.dependency_overrides.pop(get_memory_service, None)


def _api_storage():
    return app.dependency_overrides[get_storage_service]()


def _api_memory():
    return app.dependency_overrides[get_memory_service]()


@pytest.fixture
def fake_join(monkeypatch, recordings_dir):
    """join_audio without ffmpeg: writes the merged file and gives a 600 s offset."""
    calls = []

    def join(first, second, directory):
        calls.append((first, second))
        out = Path(directory) / "sonorus-merged-test.flac"
        out.write_bytes(b"merged")
        return str(out), 600.0

    monkeypatch.setattr(recording_merge, "join_audio", join)
    return calls


def _recorded(recordings_dir, name):
    path = recordings_dir / name
    path.write_bytes(b"audio")
    levels_path(path).write_bytes(b"levels")
    return path


def _api_two(recordings_dir):
    storage = _api_storage()
    a, b = _recorded(recordings_dir, "sonorus-rec-a.wav"), _recorded(recordings_dir, "sonorus-rec-b.wav")
    early = _save(storage, a, [
        Segment(0.0, 2.0, "hi", "SPEAKER_00", speaker_resolved=ALICE, embedding=_emb(1.0, 0.3, 0.0)),
    ], title="Planning call", started_at="2026-12-21T10:00:00+01:00")
    late = _save(storage, b, [
        Segment(0.0, 2.0, "yo", "SPEAKER_00", speaker_resolved=ALICE, embedding=_emb(1.0, 0.0, 0.3)),
        Segment(2.0, 4.0, "hey", "SPEAKER_01", speaker_resolved=BOB, embedding=_emb(0.0, 1.0, 0.0)),
    ], title="Planning call 2", started_at="2026-12-21T10:40:00+01:00")
    memory = _api_memory()
    commit = CommitService(memory, storage)
    commit.commit_speaker(ALICE)
    commit.commit_speaker(BOB)
    memory.set_name(ALICE, "Alice")
    memory.save_names_only()
    return early, late, a, b


@pytest.mark.parametrize("order", ["early first", "late first"])
def test_merge_keeps_the_earlier_recording_whatever_the_order_given(client, recordings_dir, fake_join, order):
    early, late, a, b = _api_two(recordings_dir)
    ids = [early, late] if order == "early first" else [late, early]

    response = client.post("/transcripts/merge", json={"ids": ids})

    assert response.status_code == 200
    assert response.json() == {"id": early}
    assert fake_join == [(str(a), str(b))]
    assert [r["id"] for r in client.get("/transcripts").json()] == [early]
    body = client.get(f"/transcripts/{early}").json()
    assert [s["start"] for s in body["segments"]] == [0.0, 600.0, 602.0]


def test_merge_deletes_the_old_audio_and_its_levels(client, recordings_dir, fake_join):
    early, late, a, b = _api_two(recordings_dir)
    assert client.post("/transcripts/merge", json={"ids": [early, late]}).status_code == 200
    assert sorted(p.name for p in recordings_dir.iterdir()) == ["sonorus-merged-test.flac"]


def test_the_audio_route_asks_the_window_to_check_again_so_a_merge_is_heard(client, recordings_dir, fake_join):
    # The address of a recording's audio stays the same when a merge gives it a new file:
    # without no-cache a player or a voice sample could play the old audio from the cache.
    early, late, _, _ = _api_two(recordings_dir)
    assert client.post("/transcripts/merge", json={"ids": [early, late]}).status_code == 200
    response = client.get(f"/transcripts/{early}/audio")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"


def test_merge_recomputes_the_voices_of_both_parts_from_the_database(client, recordings_dir, fake_join):
    early, late, _, _ = _api_two(recordings_dir)
    assert client.post("/transcripts/merge", json={"ids": [early, late]}).status_code == 200

    memory = _api_memory()
    expected, _ = CommitService(memory, _api_storage())._avg_from_db(ALICE)
    assert np.allclose(memory.known_speakers[ALICE], expected, atol=1e-6)
    assert BOB in memory.known_speakers


def test_merge_changes_nothing_when_the_audio_cannot_be_joined(client, recordings_dir, monkeypatch):
    early, late, a, b = _api_two(recordings_dir)

    def broken(first, second, directory):
        raise audio_merge.AudioMergeError("ffmpeg failed")

    monkeypatch.setattr(recording_merge, "join_audio", broken)
    response = client.post("/transcripts/merge", json={"ids": [early, late]})

    assert response.status_code == 422
    assert response.json()["code"] == "audio_not_readable"
    assert sorted(r["id"] for r in client.get("/transcripts").json()) == sorted([early, late])
    assert a.exists() and b.exists()


def test_merge_deletes_the_new_audio_when_the_database_refuses(client, recordings_dir, fake_join, monkeypatch):
    early, late, a, b = _api_two(recordings_dir)

    def broken(self, *args, **kwargs):
        raise sqlite3.OperationalError("disk I/O error")

    monkeypatch.setattr(TranscriptStorageService, "merge", broken)
    with pytest.raises(sqlite3.OperationalError):
        client.post("/transcripts/merge", json={"ids": [early, late]})

    assert sorted(p.name for p in recordings_dir.glob("*.wav")) == ["sonorus-rec-a.wav", "sonorus-rec-b.wav"]
    assert not (recordings_dir / "sonorus-merged-test.flac").exists()


@pytest.mark.parametrize("ids", [[1], [1, 1], [1, 2, 3]])
def test_merge_needs_two_different_recordings(client, recordings_dir, fake_join, ids):
    _api_two(recordings_dir)
    _save(_api_storage(), recordings_dir / "c.wav", [Segment(0.0, 1.0, "c", "SPEAKER_00")])
    response = client.post("/transcripts/merge", json={"ids": ids})
    assert response.status_code == 400
    assert response.json()["code"] == "merge_needs_two"
    assert fake_join == []


def test_merge_of_an_unknown_recording_is_404(client, recordings_dir, fake_join):
    early, _, _, _ = _api_two(recordings_dir)
    assert client.post("/transcripts/merge", json={"ids": [early, 999]}).status_code == 404


def test_merge_refuses_a_recording_with_speakers_and_one_without(client, recordings_dir, fake_join):
    early, _, _, _ = _api_two(recordings_dir)
    plain = _save(_api_storage(), _recorded(recordings_dir, "c.wav"), [Segment(0.0, 1.0, "c", "")],
                  title="Notes only", started_at="2026-12-21T11:00:00+01:00", diarized=False)

    response = client.post("/transcripts/merge", json={"ids": [early, plain]})

    assert response.status_code == 409
    assert response.json() == {"code": "merge_speakers_differ", "detail": 'Identify speakers in "Notes only" first.'}
    assert fake_join == []


def test_two_recordings_without_speakers_merge(client, recordings_dir, fake_join):
    storage = _api_storage()
    one = _save(storage, _recorded(recordings_dir, "a.wav"), [Segment(0.0, 1.0, "a", "")], diarized=False,
                started_at="2026-12-21T10:00:00+01:00")
    two = _save(storage, _recorded(recordings_dir, "b.wav"), [], diarized=False,
                started_at="2026-12-21T10:10:00+01:00")
    assert client.post("/transcripts/merge", json={"ids": [one, two]}).status_code == 200


def test_merge_refuses_a_recording_in_the_queue(client, recordings_dir, fake_join):
    early, late, _, b = _api_two(recordings_dir)
    queue = app.dependency_overrides[get_transcription_queue]()
    queue.add(audio_path=str(b), title="Planning call 2", whisper_model="small", language=None,
              kind="transcribe_again", transcript_id=late)

    response = client.post("/transcripts/merge", json={"ids": [early, late]})

    assert response.status_code == 409
    assert response.json() == {"code": "transcript_busy",
                               "detail": '"Planning call 2" is in the transcription queue.'}
    assert fake_join == []


def test_merge_refuses_a_recording_whose_audio_is_gone(client, recordings_dir, fake_join):
    early, late, a, _ = _api_two(recordings_dir)
    a.unlink()
    response = client.post("/transcripts/merge", json={"ids": [early, late]})
    assert response.status_code == 409
    assert response.json() == {"code": "audio_not_found", "detail": 'The audio of "Planning call" could not be found.'}


def test_while_merging_the_recordings_take_no_job_and_no_edit(client, recordings_dir, monkeypatch):
    early, late, a, b = _api_two(recordings_dir)
    queue = app.dependency_overrides[get_transcription_queue]()
    seen = {}

    def join(first, second, directory):
        with pytest.raises(TranscriptBusy):
            queue.add(audio_path=first, title="x", whisper_model="small", language=None,
                      kind="transcribe_again", transcript_id=early)
        try:
            _refuse_if_busy(queue, late)
        except Refusal as refusal:
            seen["edit"] = refusal.status_code, refusal.code
        out = Path(directory) / "sonorus-merged-test.flac"
        out.write_bytes(b"merged")
        return str(out), 600.0

    monkeypatch.setattr(recording_merge, "join_audio", join)
    assert client.post("/transcripts/merge", json={"ids": [early, late]}).status_code == 200
    assert seen["edit"] == (409, "transcript_busy")
    # Held no more once merged.
    queue.add(audio_path="x.wav", title="x", whisper_model="small", language=None,
              kind="transcribe_again", transcript_id=early)


def test_hold_for_merge_refuses_a_recording_that_has_a_job(recordings_dir):
    queue = app.dependency_overrides[get_transcription_queue]()
    queue.add(audio_path="x.wav", title="x", whisper_model="small", language=None, kind="transcribe_again",
              transcript_id=7)
    with pytest.raises(TranscriptBusy) as busy:
        with queue.hold_for_merge([3, 7]):
            pass
    assert busy.value.args[0] == 7
    with queue.hold_for_merge([3]):
        assert queue.is_merging(3) and not queue.is_merging(7)
    assert not queue.is_merging(3)


@needs_ffmpeg
def test_merge_with_real_audio(client, recordings_dir):
    a, b = recordings_dir / "sonorus-rec-a.wav", recordings_dir / "sonorus-import-b.mp3"
    _tone(a, 1.0, 48000)
    _tone(b, 1.0, 16000)
    storage = _api_storage()
    early = _save(storage, a, [Segment(0.0, 1.0, "one", "SPEAKER_00")], started_at="2026-12-21T10:00:00+01:00")
    late = _save(storage, b, [Segment(0.0, 1.0, "two", "SPEAKER_00")], started_at="2026-12-21T10:10:00+01:00")

    assert client.post("/transcripts/merge", json={"ids": [late, early]}).status_code == 200

    t = storage.load(early)
    assert Path(t.audio_path).exists() and Path(t.audio_path).suffix == ".flac"
    assert t.segments[1].start == pytest.approx(1.0, abs=1e-3)
    assert not a.exists() and not b.exists()
