import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '../../api/ApiProvider'
import { ApiError } from '../../api/client'
import { announceNoteFromElsewhere } from '../../api/note-elsewhere'
import { onMentionChange } from '../../api/note-mentions'
import { queryKeys, readNote, setHasNote, useKeepNote, useWriteNote } from '../../api/queries'
import type { Note, NoteOwner, TranscriptListItem } from '../../api/types'
import { toast } from '../../components/Toast/toast-store'
import { onBeforeClose } from '../../platform/before-close'
import { createNoteAutosave, type NoteAutosave } from './note-autosave'

const failure = (error: unknown) => (error instanceof ApiError && error.status === 0
  ? 'the backend is not reachable'
  : error instanceof Error ? error.message : String(error))

const NOTE_CONFLICT_MESSAGE = 'Notes changed elsewhere while you typed: both versions of a paragraph are kept'

// One saver for the notes of the screen: it saves about a second after typing stops,
// and at once when the recording shown changes, when the screen goes and before the
// window closes. A failure says so once; the text stays in the editor and is tried
// again with the next change or the next of those moments.
//
// It follows WS /ws/events too: a note changed elsewhere is read and merged with what
// was typed, into the cache and the open editor; one it does not keep leaves the
// cache, to be read again when it opens.
//
// shown is whose note the screen shows: a recording's id, or a job's before it is one.
export function useNotesSaver(shown: NoteOwner | null): NoteAutosave {
  const api = useApi()
  const queries = useQueryClient()
  const write = useWriteNote()
  const keep = useKeepNote()
  // The saver is made once; what it uses is the one of the latest render.
  const latest = useRef({ api, write, keep })
  latest.current = { api, write, keep }
  const [saver] = useState(() => createNoteAutosave({
    write: (id, doc, version) => latest.current.write(id, doc, version),
    read: async id => {
      const { content, version, writer } = await readNote(latest.current.api, id)
      return { content, version, writer }
    },
    local: id => queries.getQueryData<Note>(queryKeys.note(id))?.content,
    apply: (id, doc, writer) => {
      latest.current.keep(id, doc)
      announceNoteFromElsewhere({ owner: id, doc, writer })
    },
    onConflict: () => toast({ message: NOTE_CONFLICT_MESSAGE }),
    onFailure: error => toast({ message: `Failed to save notes: ${failure(error)}`, type: 'error' }),
  }))

  useEffect(() => onBeforeClose(saver.flush), [saver])
  useEffect(() => () => { void saver.flush() }, [saver])
  // Leaving a recording, for another one, a job or nothing.
  useEffect(() => { void saver.flush() }, [saver, shown])
  useEffect(() => onMentionChange(change => saver.followMentions(change)), [saver])
  useEffect(() => api.subscribeAppEvents(event => {
    // Connected, first or again: what changed while away was not heard.
    if (event.type === 'connected') {
      saver.recheck()
      return
    }
    if (event.type !== 'note_changed') return
    // A note written to a job: its own, and once its transcript took it, the recording's
    // too (with the version it had).
    const owners: NoteOwner[] = []
    if (event.job_id !== null) owners.push(event.job_id)
    if (event.transcript_id !== null) owners.push(event.transcript_id)
    for (const owner of owners) {
      setHasNote(queries, owner, event.version !== null)
      if (!saver.heard(owner, event.version)) {
        queries.removeQueries({ queryKey: queryKeys.note(owner), exact: true })
      }
    }
    // A recording the list does not have yet: one the backend kept without audio for the
    // note of a recording that was lost.
    const listed = queries.getQueryData<TranscriptListItem[]>(queryKeys.transcripts)
    if (event.transcript_id !== null && listed && !listed.some(item => item.id === event.transcript_id)) {
      void queries.invalidateQueries({ queryKey: queryKeys.transcripts })
    }
  }), [api, queries, saver])
  return saver
}
