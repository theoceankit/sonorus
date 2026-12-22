"""Folders of recordings: a recording is in one folder or in none. The folders,
the moves, and what else in the app touches a recording's folder: deleting,
merging, transcribing again, Delete all data, and older databases."""
import sqlite3

import pytest
from fastapi.testclient import TestClient

import app.db.migrations as migrations
from app.api.dependencies import get_memory_service, get_storage_service
from app.api.main import app
from app.db.migrations import ensure_schema
from app.models.segment import Segment
from app.models.transcript import Transcript
from app.services.speaker_memory_service import SpeakerMemoryService
from app.services.transcript_storage_service import (
    FolderNameTaken, FolderNotFound, FolderOrderStale, TranscriptStorageService,
)


@pytest.fixture
def storage(tmp_path):
    return TranscriptStorageService(db_path=str(tmp_path / "t.db"))


@pytest.fixture
def client(storage, tmp_path):
    app.dependency_overrides[get_storage_service] = lambda: storage
    app.dependency_overrides[get_memory_service] = lambda: SpeakerMemoryService(db_path=str(tmp_path / "m.db"))
    yield TestClient(app)
    app.dependency_overrides.clear()


def _save(storage, title="a"):
    return storage.save(Transcript(audio_path=f"/rec/{title}.wav", language="en", title=title,
                                   segments=[Segment(0.0, 2.0, "Hello", "SPEAKER_00")]))


def _folder_of(storage) -> dict:
    return {row["id"]: row["folder_id"] for row in storage.list_all()}


# ── The folders ──────────────────────────────────────────────────────────────

def test_a_new_recording_is_in_no_folder(storage):
    db_id = _save(storage)
    assert _folder_of(storage) == {db_id: None}
    assert storage.list_folders() == []


def test_a_folder_is_made_with_its_recordings(storage):
    a, b = _save(storage, "a"), _save(storage, "b")
    folder = storage.create_folder("Acme", [b, 999])
    assert storage.list_folders() == [{"id": folder, "name": "Acme"}]
    assert _folder_of(storage) == {a: None, b: folder}


@pytest.mark.parametrize("name, same", [("Acme", "ACME"), ("Проект", "ПРОЕКТ"), ("Caf\u00e9", "cafe\u0301")])
def test_names_are_unique_whatever_their_case_and_script(storage, name, same):
    db_id = _save(storage)
    first = storage.create_folder(name)
    with pytest.raises(FolderNameTaken):
        storage.create_folder(same, [db_id])
    assert _folder_of(storage) == {db_id: None}
    other = storage.create_folder("Other")
    with pytest.raises(FolderNameTaken):
        storage.rename_folder(other, same)
    storage.rename_folder(first, same)
    assert {"id": first, "name": same} in storage.list_folders()


def test_renaming_or_deleting_a_folder_that_is_gone(storage):
    for change in (lambda: storage.rename_folder(5, "x"), lambda: storage.delete_folder(5)):
        with pytest.raises(FolderNotFound):
            change()


def test_deleting_a_folder_keeps_its_recordings(storage):
    a, b = _save(storage, "a"), _save(storage, "b")
    gone, kept = storage.create_folder("Gone", [a]), storage.create_folder("Kept", [b])
    storage.delete_folder(gone)
    assert _folder_of(storage) == {a: None, b: kept}
    assert len(storage.load(a).segments) == 1


def test_the_id_of_a_deleted_folder_is_never_given_again(storage):
    first = storage.create_folder("One")
    storage.delete_folder(first)
    assert storage.create_folder("Two") > first


# ── Moving ───────────────────────────────────────────────────────────────────

def test_recordings_move_between_folders_and_out(storage):
    a, b = _save(storage, "a"), _save(storage, "b")
    one, two = storage.create_folder("One", [a]), storage.create_folder("Two")
    storage.set_folder_many([a, b, 999], two)
    assert _folder_of(storage) == {a: two, b: two}
    storage.set_folder_many([a], None)
    assert _folder_of(storage) == {a: None, b: two}
    with pytest.raises(FolderNotFound):
        storage.set_folder_many([b], 999)
    assert _folder_of(storage) == {a: None, b: two}
    assert one != two


def test_a_pin_and_a_folder_do_not_touch_each_other(storage):
    a = _save(storage)
    folder = storage.create_folder("One", [a])
    storage.set_pinned_many([a], True)
    storage.set_folder_many([a], folder)
    row = storage.list_all()[0]
    assert row["folder_id"] == folder and row["pinned"] is not None


# ── The order in a folder ────────────────────────────────────────────────────

def _places(storage) -> dict:
    return {row["id"]: row["folder_position"] for row in storage.list_all()}


def test_a_folder_keeps_the_order_given_and_a_recording_put_in_later_has_no_place(storage):
    a, b, c = (_save(storage, name) for name in "abc")
    folder = storage.create_folder("One", [a, b])
    assert _places(storage) == {a: None, b: None, c: None}
    storage.set_folder_order(folder, [b, a])
    storage.set_folder_many([a, c], folder)
    assert _places(storage) == {b: 0, a: 1, c: None}


def test_an_order_that_is_not_of_exactly_those_in_the_folder_is_refused(storage):
    a, b, c = (_save(storage, name) for name in "abc")
    folder = storage.create_folder("One", [a, b])
    for ids in ([a], [a, a, b], [a, b, c]):
        with pytest.raises(FolderOrderStale):
            storage.set_folder_order(folder, ids)
    assert _places(storage) == {a: None, b: None, c: None}
    with pytest.raises(FolderNotFound):
        storage.set_folder_order(999, [])


@pytest.mark.parametrize("leave", [
    lambda storage, a, other: storage.set_folder_many([a], None),
    lambda storage, a, other: storage.set_folder_many([a], other),
    lambda storage, a, other: storage.delete_folder(storage.list_folders()[0]["id"]),
])
def test_a_recording_that_leaves_its_folder_leaves_its_place_there(storage, leave):
    a = _save(storage)
    folder, other = storage.create_folder("One", [a]), storage.create_folder("Two")
    storage.set_folder_order(folder, [a])
    leave(storage, a, other)
    assert _places(storage) == {a: None}


@pytest.mark.parametrize("early_in", [True, False])
def test_a_merge_keeps_the_place_in_the_folder_it_keeps(storage, early_in):
    early, late, other = (_save(storage, name) for name in "abc")
    folder = storage.create_folder("One", [late, other, *([early] if early_in else [])])
    storage.set_folder_order(folder, [other, late, *([early] if early_in else [])])
    storage.merge(early, late, "/rec/m.flac", 2.0)
    assert _places(storage) == {other: 0, early: 2 if early_in else 1}


# ── What else touches a recording ────────────────────────────────────────────

@pytest.mark.parametrize("early_in, late_in, expected", [
    ("One", "Two", "One"), (None, "Two", "Two"), ("One", None, "One"), (None, None, None)])
def test_a_merge_keeps_the_folder_of_the_earlier_else_of_the_later(storage, early_in, late_in, expected):
    early, late = _save(storage, "a"), _save(storage, "b")
    ids = {name: storage.create_folder(name) for name in ("One", "Two")}
    for db_id, name in ((early, early_in), (late, late_in)):
        if name:
            storage.set_folder_many([db_id], ids[name])
    storage.merge(early, late, "/rec/m.flac", 2.0)
    assert _folder_of(storage) == {early: ids.get(expected)}


def test_a_recording_transcribed_again_stays_in_its_folder(storage):
    a = _save(storage)
    folder = storage.create_folder("One", [a])
    storage.replace(a, Transcript(audio_path="/rec/a.wav", language="de", segments=[Segment(0.0, 1.0, "Hallo", "SPEAKER_00")]))
    assert _folder_of(storage) == {a: folder}


def test_delete_all_data_takes_the_folders_too(storage):
    storage.create_folder("One", [_save(storage)])
    storage.clear()
    assert storage.list_folders() == []


def test_an_older_database_gets_folders_and_keeps_its_recordings(tmp_path, monkeypatch):
    path = str(tmp_path / "v12.db")
    monkeypatch.setattr(migrations, "LATEST", 12)
    ensure_schema(path)
    with sqlite3.connect(path) as conn:
        conn.execute("INSERT INTO transcriptions (audio_file, created_at, title) VALUES ('/rec/a.wav', '2026-12-01T10:00:00', 'a')")
    monkeypatch.undo()
    storage = TranscriptStorageService(db_path=path)
    assert [(r["title"], r["folder_id"]) for r in storage.list_all()] == [("a", None)]
    assert storage.list_folders() == []


# ── The routes ───────────────────────────────────────────────────────────────

def test_the_routes_of_a_folder(client, storage):
    a = _save(storage)
    made = client.post("/folders", json={"name": "  Acme ", "transcript_ids": [a]})
    assert made.status_code == 201
    folder = made.json()
    assert folder["name"] == "Acme"
    assert client.get("/transcripts").json()[0]["folder_id"] == folder["id"]

    assert client.patch(f"/folders/{folder['id']}", json={"name": "Acme Inc"}).json() == {"id": folder["id"], "name": "Acme Inc"}
    assert client.get("/folders").json() == [{"id": folder["id"], "name": "Acme Inc"}]
    assert client.post("/transcripts/folder", json={"ids": [a], "folder_id": None}).status_code == 204
    assert client.get("/transcripts").json()[0]["folder_id"] is None
    assert client.delete(f"/folders/{folder['id']}").status_code == 204
    assert client.get("/folders").json() == []


def test_the_route_of_the_order(client, storage):
    a, b = _save(storage, "a"), _save(storage, "b")
    folder = storage.create_folder("One", [a, b])
    assert client.put(f"/folders/{folder}/order", json={"ids": [b, a]}).status_code == 204
    assert {r["id"]: r["folder_position"] for r in client.get("/transcripts").json()} == {b: 0, a: 1}
    stale = client.put(f"/folders/{folder}/order", json={"ids": [a]})
    assert (stale.status_code, stale.json()["code"]) == (409, "folder_order_stale")
    assert client.put("/folders/999/order", json={"ids": []}).status_code == 404


def test_the_routes_refuse_a_taken_name(client):
    client.post("/folders", json={"name": "Acme"})
    other = client.post("/folders", json={"name": "Other"}).json()["id"]
    for answer in (client.post("/folders", json={"name": "acme"}), client.patch(f"/folders/{other}", json={"name": "ACME"})):
        assert answer.status_code == 409
        assert answer.json()["code"] == "folder_name_taken"


@pytest.mark.parametrize("name", ["", "   ", "x" * 201])
def test_the_routes_refuse_a_name_that_cannot_be(client, name):
    assert client.post("/folders", json={"name": name}).status_code == 422


def test_the_routes_of_a_folder_that_is_gone(client, storage):
    a = _save(storage)
    assert client.patch("/folders/9", json={"name": "x"}).status_code == 404
    assert client.delete("/folders/9").status_code == 404
    assert client.post("/transcripts/folder", json={"ids": [a], "folder_id": 9}).status_code == 404
