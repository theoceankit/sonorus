---
sidebar_position: 21
---

# Recording Merge

`app/services/recording_merge.py` makes two recordings one, for `POST /transcripts/merge` ([API](../api/endpoints.md#post-transcriptsmerge)): a call recorded in two parts, or a recording stopped by mistake and started again. In the window it comes from a drop of one recording on another in the sidebar, or from Merge recordings in the menu of two ([Electron UI](../ui/electron/overview.md#merging-recordings)).

---

## `merge_recordings(ids, storage, memory, queue, recordings_dir, delete_audio) → int`

Returns the id of the merged recording, the earlier of the two. Steps, all or none until the database is written:

1. **Order.** Earlier first by `created_at` of `recording_meta()` (when it was recorded), then by id; the order of `ids` does not count. Two different ids are needed (`merge_needs_two`), both there (`MergeNotFound`, 404).
2. **Hold.** `TranscriptionQueue.hold_for_merge()` holds both: a recording with a job in the queue, or held by another merge, is refused (`transcript_busy`), and while the merge runs no job is added over either and the routes that change them refuse. The hold ends with the merge, whatever happened.
3. **Check.** Both with speakers or both without (`diarized`, `merge_speakers_differ`): a recording without speakers joined to one with them would leave its part with no voices to tell apart. The audio of both must be there (`audio_not_found`).
4. **Join the audio.** `join_audio()` of `app/services/audio_merge.py` decodes each file with ffmpeg to mono 48 kHz PCM in a temporary folder, takes the length of the first from its frame count (the offset of the second part, exact to the sample, also for a file whose container gives no length) and writes them one after the other as `recordings/sonorus-merged-<uuid>.flac`, lossless. A failed ffmpeg deletes what it wrote and raises `AudioMergeError` (`422 audio_not_readable`).
5. **Write.** `TranscriptStorageService.merge()` in one transaction ([its rules](TranscriptStorageService.md#mergeearlier_id-later_id-audio_file-offset--dict)). If it fails, the new audio file is deleted and both recordings stay as they were.
6. **Clean up.** The old audio files go through `delete_audio`, the route's `_delete_owned_recording()`: a file of the app that no transcript refers to any more is deleted with its waveform levels, an imported original never. Then `CommitService.recompute_or_remove()` for every speaker of the two, from the database (I4). Errors here are only logged: the merge is done.

Speakers are not resolved again: each segment keeps the speaker it had, the user's corrections included (I3). A voice found in both parts is the same speaker only when both parts said so already; the raw labels of the later part are renumbered, so two unnamed voices never become one by their label.

---

## In the UI

The window asks first, as before a deletion: Merge 2 recordings?, both titles earlier first, and that it cannot be undone. While the request runs both rows say Merging… in place of their speakers, take no drag, and the open one is read only. The note open in the editor is saved before the request, so the merge takes what was typed.
