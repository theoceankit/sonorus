"""Two recordings made one: POST /transcripts/merge.

The parts go in the order they were recorded (RECORDED_AT, then id), whatever
order they are given in: the earlier one stays and the later one follows it.
While the audio is joined the queue holds both, so no job starts over them and
no edit reaches them; the database changes in one transaction
(TranscriptStorageService.merge()), and only then do the old audio files go and
the voices of both parts' speakers get recomputed (CommitService, I2, I4).
Anything that fails before the transaction leaves both recordings as they were.
"""
import os
from pathlib import Path

from app.logger import get_logger
from app.services.audio_merge import AudioMergeError, join_audio
from app.services.commit_service import CommitService
from app.services.transcription_queue import TranscriptBusy

log = get_logger("RecordingMerge")


class MergeRefused(Exception):
    """The recordings cannot be merged: a code and a message for the user."""

    def __init__(self, code: str, message: str, status_code: int = 409):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class MergeNotFound(Exception):
    """One of the recordings is not there."""


def _order(storage, ids: list[int]) -> list[dict]:
    metas = []
    for db_id in ids:
        meta = storage.recording_meta(db_id)
        if meta is None:
            raise MergeNotFound(db_id)
        metas.append(meta)
    return sorted(metas, key=lambda m: (m["created_at"], m["id"]))


def merge_recordings(ids: list[int], storage, memory, queue, recordings_dir: str | Path,
                     delete_audio) -> int:
    """Merge the two recordings of ids; the id of the one that stays.
    delete_audio(path) deletes an old audio file of the app once no transcript
    uses it, with its waveform levels. MergeRefused, MergeNotFound and
    AudioMergeError change nothing."""
    if len(ids) != 2 or ids[0] == ids[1]:
        raise MergeRefused("merge_needs_two", "Choose two recordings to merge.", status_code=400)
    earlier, later = _order(storage, ids)
    try:
        with queue.hold_for_merge([earlier["id"], later["id"]]):
            audio_file, merged = _merge_held(earlier, later, storage, recordings_dir)
    except TranscriptBusy as busy:
        title = earlier["title"] if busy.args[0] == earlier["id"] else later["title"]
        raise MergeRefused("transcript_busy", f'"{title}" is in the transcription queue.')

    for old in dict.fromkeys(merged["audio_files"]):
        if old != audio_file:
            delete_audio(old)
    commit = CommitService(memory, storage)
    for speaker_id in merged["speakers"]:
        try:
            commit.recompute_or_remove(speaker_id)
        except Exception:
            log.exception(f"Could not recompute speaker {speaker_id} after a merge")
    return earlier["id"]


def _merge_held(earlier: dict, later: dict, storage, recordings_dir) -> tuple[str, dict]:
    parts = [storage.load(m["id"], with_embeddings=False) for m in (earlier, later)]
    if parts[0].diarized != parts[1].diarized:
        plain = earlier if not parts[0].diarized else later
        raise MergeRefused("merge_speakers_differ", f'Identify speakers in "{plain["title"]}" first.')
    for meta, part in zip((earlier, later), parts):
        if not os.path.isfile(part.audio_path):
            raise MergeRefused("audio_not_found", f'The audio of "{meta["title"]}" could not be found.')
    audio_file, offset = join_audio(parts[0].audio_path, parts[1].audio_path, recordings_dir)
    try:
        return audio_file, storage.merge(earlier["id"], later["id"], audio_file, offset)
    except BaseException:
        Path(audio_file).unlink(missing_ok=True)
        raise
