import type { JSONContent } from '@tiptap/react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { onNoteFromElsewhere } from '../../api/note-elsewhere'
import { onMentionChange } from '../../api/note-mentions'
import { isJobNote, queryKeys, useKeepNote, useNote, useSpeakers, useTranscript } from '../../api/queries'
import { effectiveSpeaker, type Note, type NoteDocument, type NoteOwner } from '../../api/types'
import { Button } from '../../components/Button/Button'
import type { NoteQuote } from '../../components/NoteEditor/note-content'
import { Stack } from '../../components/Stack/Stack'
import { usePlayback, type Playback } from '../../media/playback'
import { useElapsedSeconds } from '../../recording/RecordingProvider'
import { copyToClipboard } from './clipboard'
import type { NoteAutosave } from './note-autosave'
import { mentionCandidates, speakerFinder } from './note-speakers'
import type { MentionCandidate } from '../../components/MentionList/mention-list'
import type { NoteChangeListener } from '../../components/NoteEditor/NoteEditor'
import styles from './EditorNotes.module.css'

// Where the time of the note's clock button comes from. The player of a recording: its
// time goes into the note, a chip takes it back there. A live recording: the time since
// it started (startedAt, ms; null while it is not live), which will be the time in its
// audio. None: a job in the queue, with no player yet. Chips take the player nowhere
// until the recording has one.
export type NoteTime =
  | { kind: 'player'; playback: Playback }
  | { kind: 'recording'; startedAt: number | null }
  | { kind: 'none' }

const NO_TIME: NoteTime = { kind: 'none' }

interface EditorNotesProps {
  // A recording's id, or a job's before it is one.
  owner: NoteOwner
  // Tab: in the right panel. Expanded: in the centre, the transcript in the right panel.
  mode: 'tab' | 'expanded'
  title?: string
  saver: NoteAutosave
  time?: NoteTime
  // Quotes from the transcript to insert once the editor is there; onQuoted says they are in.
  quotes?: NoteQuote[] | null
  onQuoted?: () => void
  // Swaps the note and the transcript between the centre and the right panel.
  onSwap: () => void
}

// The editor (Tiptap and ProseMirror) is a third of the UI's code: it loads the
// first time a note opens, not with the window.
const NotesPanel = lazy(() => import('../../components/NotesPanel/NotesPanel').then(module => ({ default: module.NotesPanel })))

const copy = (markdown: string) => { void copyToClipboard(markdown) }
const openLink = (href: string) => { void window.electronAPI?.openLink(href) }

// The note of a recording, or of a new file in the queue before it is one, saved as it
// is typed. It opens with what the editor had last, saved or not, so moving it between
// the tab and the transcript loses nothing.
export function EditorNotes({ owner, mode, title, saver, time = NO_TIME, quotes, onQuoted, onSwap }: EditorNotesProps) {
  const note = useNote(owner)
  const speakers = useSpeakers().data
  const findSpeaker = useMemo(() => speakerFinder(speakers ?? []), [speakers])
  // Who @ offers: everyone named, those of this recording first, as they first speak.
  // A job has no speakers of its own yet: only those of the base are offered.
  const segments = useTranscript(isJobNote(owner) ? null : owner).data?.segments
  const candidates = useMemo(() => {
    const inRecording = [...new Set(segments?.map(effectiveSpeaker) ?? [])]
    return mentionCandidates(speakers ?? [], inRecording)
  }, [speakers, segments])
  const keep = useKeepNote()
  // What changes are made from: the note as it first loaded, for the saver to merge
  // a change from elsewhere with them.
  const loaded = note.data
  useEffect(() => {
    if (loaded) saver.loaded(owner, { content: loaded.content, version: loaded.version })
  }, [saver, owner, loaded])
  const fromElsewhere = useCallback((listener: NoteChangeListener) => onNoteFromElsewhere(({ owner: id, doc, writer }) => {
    if (id === owner) listener(doc as JSONContent, writer)
  }), [owner])
  // The same function for every render, so the editor does not render with the player's time.
  const change = useCallback((doc: JSONContent) => {
    keep(owner, doc as NoteDocument)
    saver.change(owner, doc as NoteDocument)
  }, [keep, saver, owner])

  if (note.isError && !note.data) {
    return (
      <Stack gap={2} padding={2} align="start" className={styles.message}>
        <span>Could not load the notes</span>
        <Button variant="secondary" size="small" onClick={() => void note.refetch()}>Retry</Button>
      </Stack>
    )
  }
  if (!note.data) return null
  return (
    <Suspense fallback={null}>
      <NoteBody
        key={`${owner} ${mode}`}
        owner={owner}
        mode={mode}
        title={title}
        findSpeaker={findSpeaker}
        candidates={candidates}
        changesFromElsewhere={fromElsewhere}
        time={time}
        quotes={quotes}
        onQuoted={onQuoted}
        onChange={change}
        onSwap={onSwap}
      />
    </Suspense>
  )
}

interface NoteBodyProps extends Omit<EditorNotesProps, 'saver' | 'time'> {
  time: NoteTime
  findSpeaker: ReturnType<typeof speakerFinder>
  changesFromElsewhere: (listener: NoteChangeListener) => () => void
  candidates: readonly MentionCandidate[]
  onChange: (doc: JSONContent) => void
}

interface NoteClockProps {
  time: number
  timeDisabled: boolean
  onSeek: (seconds: number) => void
}

// A live recording and its job are one component, so the editor stays as the
// recording stops and waits in the queue.
function NoteBody({ time, ...props }: NoteBodyProps) {
  return time.kind === 'player'
    ? <PlayerNote {...props} playback={time.playback} />
    : <ClockNote {...props} startedAt={time.kind === 'recording' ? time.startedAt : null} />
}

type NoteBodyRest = Omit<NoteBodyProps, 'time'>

function PlayerNote({ playback, ...props }: NoteBodyRest & { playback: Playback }) {
  const time = usePlayback(playback, state => Math.floor(state.currentTime))
  const ready = usePlayback(playback, state => state.status === 'ready')
  const seek = useCallback((seconds: number) => playback.seek(seconds), [playback])
  return <NoteEditorPanel {...props} time={time} timeDisabled={!ready} onSeek={seek} />
}

const NO_SEEK = () => {}

// The time since the live recording started: where the moment will be in its audio.
function ClockNote({ startedAt, ...props }: NoteBodyRest & { startedAt: number | null }) {
  const time = useElapsedSeconds(startedAt)
  return <NoteEditorPanel {...props} time={time} timeDisabled={startedAt === null} onSeek={NO_SEEK} />
}

// The editor reads the note once, as it opens: what it has after that is its own,
// and the cache follows it rather than the other way round.
function NoteEditorPanel({ owner, mode, title, findSpeaker, candidates, changesFromElsewhere, time, timeDisabled, onSeek, quotes, onQuoted, onChange, onSwap }: NoteBodyRest & NoteClockProps) {
  const queries = useQueryClient()
  const [content] = useState(() => queries.getQueryData<Note>(queryKeys.note(owner))?.content as JSONContent | null | undefined)
  return (
    <NotesPanel
      mode={mode}
      title={title}
      content={content}
      findSpeaker={findSpeaker}
      candidates={candidates}
      mentionChanges={onMentionChange}
      changesFromElsewhere={changesFromElsewhere}
      time={time}
      timeDisabled={timeDisabled}
      onSeek={onSeek}
      quotes={quotes}
      onQuoted={onQuoted}
      onChange={onChange}
      onCopy={copy}
      onOpenLink={openLink}
      onSwap={onSwap}
      autoFocus={mode === 'expanded'}
    />
  )
}

