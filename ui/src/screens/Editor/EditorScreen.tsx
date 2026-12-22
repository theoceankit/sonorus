import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useApi } from '../../api/ApiProvider'
import type { Note, NoteOwner, TranscriptListItem } from '../../api/types'
import { pinnedIdsOf } from '../../api/pins'
import { queryKeys, useMergeRecordings, useFolders, useMergingIds, useQueue, useReorderFolder, useReorderPinned, useSetOpened, useSetPinned, useSpeakers, useTranscripts, useUpdateTranscriptTitle } from '../../api/queries'
import { IconButton } from '../../components/IconButton/IconButton'
import { MenuAction, MenuDivider, MenuSub } from '../../components/Menu/Menu'
import { PanelResizer } from '../../components/PanelResizer/PanelResizer'
import { Sidebar, type SidebarFolder, type SidebarRecording, type SidebarSection, type SidebarSlotState } from '../../components/Sidebar/Sidebar'
import { stillListed } from '../../components/Sidebar/multi-select'
import { toast } from '../../components/Toast/toast-store'
import { TitlebarSearch, type SearchTarget } from '../../search/TitlebarSearch'
import { Titlebar } from '../../components/Titlebar/Titlebar'
import { returnFocus, Tooltip } from '../../components/Tooltip/Tooltip'
import { prefersReducedMotion, useLingering } from '../../presence'
import { cx } from '../../styles/cx'
import { createKeyStore } from '../../media/active-segment'
import { EmptyState } from '../Home/EmptyState'
import { ImportDialog } from '../Home/ImportDialog'
import { NewRecordingDialog } from '../Home/NewRecordingDialog'
import { StopRecordingDialog } from '../../recording/StopRecordingDialog'
import type { WindowIntent } from '../../platform/electron-api'
import { savedCollapsed, settingsStore, useCollapsedSections, useExpandedFolders, useFirstDayOfWeek, useNotesInCentre, useSavedInspectorWidth, useSavedSidebarWidth } from '../../platform/settings'
import { MOVE_DURATION } from '../../styles/motion'
import { useWindowIntent } from '../../platform/window-intent'
import { pickRecording, useRecentRecordings } from '../Home/last-opened'
import { useNewTranscription } from '../Home/useNewTranscription'
import { useSettingsDialog } from '../Settings/SettingsProvider'
import { QueueJobPanel } from '../Queue/QueueJobPanel'
import { useQueueRows } from '../Queue/queue-rows'
import { reorderIds, type DropPlace } from '../../reorder'
import { QueueTitlebarStatus } from '../Queue/QueueTitlebarStatus'
import { LiveRecordingControl, LiveRecordingSection } from '../../recording/LiveRecording'
import { LiveRecordingPanel } from '../../recording/LiveRecordingPanel'
import { useRecording } from '../../recording/RecordingProvider'
import { SpeakersDialog } from '../Speakers/SpeakersDialog'
import type { Playback } from '../../media/playback'
import { DeleteRecordingDialog, type RecordingToDelete } from './DeleteRecordingDialog'
import { MergeRecordingsDialog, type RecordingToMerge } from './MergeRecordingsDialog'
import { EditorNotes, type NoteTime } from './EditorNotes'
import { restoreTranscriptPlace, transcriptPlace } from './swap-place'
import { useNotesSaver } from './useNotesSaver'
import { EditorPlayer, useTranscriptPlayback } from './EditorPlayer'
import { InspectorPanel } from './InspectorPanel'
import { INITIAL_PANELS, shownInspectorWidth, shownSidebarWidth, togglePanel, visiblePanels, type Panel } from './panels'
import { inFolder } from '../../api/folders'
import { dateSectionOf, goneFromList, groupRecordings, leftList, mergeOrder, mergeRefusal, placeJobs, shownRows, stackSpeakers, type ListRow } from './recordings'
import { expandFolder, RecordingFolderOptions, useFolderActions, useMoveRecordings, useSortedFolders } from './folders'
import { useEscapeClose } from './escape-close'
import { useIdentifySpeakersOf } from './identify-speakers'
import { TranscribeAgain } from './TranscribeAgainDialog'
import { useSearchJump, type SearchJump } from './search-jump'
import { useHistoryKeys } from './history-keys'
import { canGoBack, canGoForward, initialSelection, needsPick, selectionReducer, shownRecording } from './selection'
import { SpeakerDialogs, type SpeakerRequest } from './SpeakerDialogs'
import { titleToSave } from './transcript'
import { TranscriptPanel, type SpeakerMenuTarget } from './TranscriptPanel'
import { useSpeakerChange } from './useSpeakerChange'
import { intentTarget } from './window-intents'
import type { NoteQuote } from '../../components/NoteEditor/note-content'
import styles from './EditorScreen.module.css'

// A recording to open from elsewhere, such as the toast of a finished job. Each
// request is a new object, so the same recording can be asked for again.
export type RecordingRequest = { id: number }

interface EditorScreenProps {
  openRequest?: RecordingRequest | null
  // The last job the queue finished (job_done): a recording's page that followed it
  // opens its transcript.
  jobDone?: { jobId: string; transcriptId: number } | null
  // The job the centre follows to its transcript, or null: App shows no toast for it.
  onFollow?: (jobId: string | null) => void
  // A click on a notification of a job that lacked an alignment model: its dialog.
  onAlignmentRequest?: (language: string) => void
  initialSelectedId?: number | null
  transcript?: ReactNode
  inspector?: ReactNode
  player?: ReactNode
  // For a story: playback standing where the board shows it, with no audio.
  playback?: Playback
  // For a story: the speaker a board shows under review.
  initialSpeakerId?: string
  // For a story: a speaker standing highlighted, as if under the pointer.
  initialHighlight?: string
  // For a story: the Speakers window open.
  initialSpeakersOpen?: boolean
  // For a story: the tab of the right panel for the recording open at the start, and the
  // note in the centre rather than what the settings say.
  initialNotes?: { tab?: 'speakers' | 'notes' | 'transcript'; inCentre?: boolean }
}

// Wide until measured, and a width from the screen itself rather than the window,
// so a story can show any size.
function useWidth() {
  const element = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(Infinity)
  useLayoutEffect(() => {
    const node = element.current!
    const measure = () => { if (node.clientWidth > 0) setWidth(node.clientWidth) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return { element, width }
}

export function EditorScreen({ openRequest, jobDone = null, onFollow, onAlignmentRequest, initialSelectedId = null, transcript, inspector, player, playback: givenPlayback, initialSpeakerId, initialHighlight, initialSpeakersOpen = false, initialNotes }: EditorScreenProps) {
  const api = useApi()
  const queries = useQueryClient()
  const transcripts = useTranscripts()
  const speakers = useSpeakers()
  const folders = useFolders()
  const sortedFolders = useSortedFolders()
  const [selection, select] = useReducer(selectionReducer, initialSelectedId, initialSelection)
  const { recordingId: selectedId, jobId } = selection
  const shownId = shownRecording(selection)
  const clearJob = useCallback(() => select({ type: 'jobGone' }), [])
  const openRecording = useCallback((id: number) => select({ type: 'open', id }), [])
  const showJob = useCallback((id: string) => select({ type: 'showJob', id }), [])
  // The page of the recording in progress: in the centre while it records, then its job
  // in the queue, then its transcript.
  const recording = useRecording()
  const liveJobId = recording.phase === 'idle' ? null : recording.jobId
  const livePage = jobId !== null && jobId === liveJobId
  const showRecording = useCallback(() => {
    if (liveJobId !== null) select({ type: 'showRecording', jobId: liveJobId })
  }, [liveJobId])
  // A recording started in this window opens its page.
  const { startedHere } = recording
  useEffect(() => {
    if (startedHere !== null) select({ type: 'showRecording', jobId: startedHere })
  }, [startedHere])
  const { follow } = selection
  useEffect(() => {
    onFollow?.(follow)
  }, [follow, onFollow])
  const goBack = useCallback(() => select({ type: 'back' }), [])
  const goForward = useCallback(() => select({ type: 'forward' }), [])
  useHistoryKeys(goBack, goForward)
  // Where the note and the transcript are: the note in its tab and the transcript in the
  // centre, or the other way round. It holds for every recording until swapped back,
  // and is saved; the choice made here wins over the settings until they have been read.
  const savedInCentre = useNotesInCentre()
  const firstDay = useFirstDayOfWeek()
  const [chosenInCentre, setChosenInCentre] = useState<boolean | null>(initialNotes?.inCentre ?? null)
  const notesInCentre = chosenInCentre ?? savedInCentre
  // Once the settings have it, they lead again: Reset preferences puts the transcript back.
  useEffect(() => {
    if (chosenInCentre !== null && chosenInCentre === savedInCentre) setChosenInCentre(null)
  }, [chosenInCentre, savedInCentre])
  // The tab of the right panel, for the recording shown: another one opens on Speakers,
  // or on Transcript if the transcript was in view there.
  // The page of a new file in the queue, or of the recording in progress, has a note too,
  // written to its job until the transcript takes it. Its Speakers tab has nobody yet, so
  // it opens on Notes.
  const noteOwner: NoteOwner | null = jobId ?? shownId
  const [notesState, setNotesState] = useState<{ id: NoteOwner | null; tab: string }>({ id: noteOwner, tab: initialNotes?.tab ?? 'speakers' })
  const notesView = notesState.id === noteOwner
    ? notesState
    : { id: noteOwner, tab: notesInCentre && (jobId !== null || notesState.tab === 'transcript') ? 'transcript' : jobId !== null ? 'notes' : 'speakers' }
  const setInspectorTab = useCallback((tab: string) => setNotesState({ id: notesView.id, tab }), [notesView.id])
  const notesSaver = useNotesSaver(noteOwner)
  // The job is done: its transcript has taken its note as it is, and so does what the
  // screen keeps of it, saved or not, before the recording opens in its place, on the tab
  // it was on.
  const latestNotesView = useRef(notesView)
  latestNotesView.current = notesView
  useEffect(() => {
    if (!jobDone) return
    const { jobId: from, transcriptId: to } = jobDone
    notesSaver.rekey(from, to)
    const kept = queries.getQueryData<Note>(queryKeys.note(from))
    if (kept && queries.getQueryData(queryKeys.note(to)) === undefined) queries.setQueryData(queryKeys.note(to), kept)
    if (latestNotesView.current.id === from) setNotesState({ id: to, tab: latestNotesView.current.tab })
    select({ type: 'jobDone', ...jobDone })
  }, [jobDone, notesSaver, queries])
  // Quotes from the transcript on their way into the note of their recording: the Notes
  // tab takes them once its editor is there.
  const [quoting, setQuoting] = useState<{ id: number; quotes: NoteQuote[] } | null>(null)
  const quoted = useCallback(() => setQuoting(null), [])
  // Escape closes the recording or the job in the centre, and the sound stops with it;
  // with the note in the centre it swaps the transcript back first, typed in or not.
  // Recordings selected in the sidebar besides the open one, or jobs of the queue: null is
  // the open one alone, as after a plain click; one of them is null at least. Escape
  // clears them before it closes anything.
  const empty = transcripts.data?.length === 0 || selection.closed
  const noteInCentre = !transcript && notesInCentre && (jobId !== null || (shownId !== null && !empty))
  const [picked, setPicked] = useState<number[] | null>(null)
  const [pickedJobs, setPickedJobs] = useState<string[] | null>(null)
  useEffect(() => {
    setPicked(null)
    setPickedJobs(null)
  }, [shownId, jobId])
  const anyPicked = picked !== null || pickedJobs !== null
  useEscapeClose(() => {
    setPicked(null)
    setPickedJobs(null)
  }, anyPicked && !noteInCentre)
  useEscapeClose(() => select({ type: 'close' }), (selectedId !== null || jobId !== null) && !noteInCentre && !anyPicked)
  useEscapeClose(() => latestSwap.current(), noteInCentre, { fromTextFields: true })
  const recent = useRecentRecordings()
  const newTranscription = useNewTranscription()
  // A click on a notification of a call: New recording, or the question to stop. Of a
  // transcription: its recording, its failed job, or the Alignment model dialog, once the
  // list or the queue says it is still there (window-intents.ts).
  const [askStop, setAskStop] = useState(false)
  const closeAskStop = useCallback(() => setAskStop(false), [])
  const { openRecordingFor } = newTranscription
  const queue = useQueue()
  // A job over a recording opens the recording itself, its job under its header; a new
  // file has a screen of its own until it is one.
  const selectQueued = useCallback((id: string) => {
    const recordingId = queue.data?.jobs.find(job => job.id === id)?.transcript_id ?? null
    if (recordingId === null) showJob(id)
    else openRecording(recordingId)
  }, [queue.data, showJob, openRecording])
  const [intent, setIntent] = useState<WindowIntent | null>(null)
  useWindowIntent(setIntent)
  const target = intent && intentTarget(intent, { transcripts: transcripts.data, transcriptsFetching: transcripts.isFetching, queue: queue.data })
  useEffect(() => {
    if (!intent || target === 'wait') return
    setIntent(null)
    if (target === 'gone') return
    if ('dialog' in intent) {
      if (intent.dialog === 'new-recording') openRecordingFor(intent.app)
      else setAskStop(true)
    } else if (intent.open === 'recording') openRecording(intent.transcriptId)
    else if (intent.open === 'job') selectQueued(intent.jobId)
    else onAlignmentRequest?.(intent.language)
  }, [intent, target, openRecordingFor, openRecording, selectQueued, onAlignmentRequest])
  const settingsDialog = useSettingsDialog()
  const [panels, setPanels] = useState(INITIAL_PANELS)
  const ownPlayback = useTranscriptPlayback(givenPlayback ? null : shownId)
  const playback = givenPlayback ?? ownPlayback
  const [speakerRequest, setSpeakerRequest] = useState<SpeakerRequest | null>(null)
  const [toDelete, setToDelete] = useState<RecordingToDelete[] | null>(null)
  const deleteOne = useCallback((recording: RecordingToDelete) => setToDelete([recording]), [])
  const [speakersOpen, setSpeakersOpen] = useState(initialSpeakersOpen)
  // Each opening starts on the list.
  const speakersWindow = useLingering(speakersOpen ? true : null)
  // The speaker under the pointer in the inspector, for the transcript and the player.
  // Only they listen to it: the screen renders nothing when it changes.
  const [highlight] = useState(() => createKeyStore<string | null>(initialHighlight ?? null))
  const speakerDialog = useLingering(speakerRequest)
  const deleteDialog = useLingering(toDelete)
  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [toTranscribeAgain, setToTranscribeAgain] = useState<SidebarRecording[] | null>(null)
  const transcribeAgainDialog = useLingering(toTranscribeAgain)
  const { start: identifySpeakers } = useIdentifySpeakersOf()
  const { mutate: rename } = useUpdateTranscriptTitle()
  const { mutate: setOpened } = useSetOpened()
  const { mutate: setPinned } = useSetPinned()
  // Two recordings to merge, by a drop of one on the other or from the menu: the question
  // first, earlier one first; recordings that cannot be merged say why instead.
  const [toMerge, setToMerge] = useState<[RecordingToMerge, RecordingToMerge] | null>(null)
  const mergeDialog = useLingering(toMerge)
  const { mutateAsync: mergeRecordings } = useMergeRecordings()
  const mergingIds = useMergingIds()
  const askMerge = useCallback((ids: number[]) => {
    const listed = ids.map(id => transcripts.data?.find(item => item.id === id)).filter(item => item !== undefined)
    const refusal = listed.length === ids.length ? mergeRefusal(listed) : 'Select two recordings to merge.'
    if (refusal) return toast({ message: refusal, type: 'error' })
    const [earlier, later] = mergeOrder(listed[0], listed[1])
    setToMerge([{ id: earlier.id, title: earlier.title }, { id: later.id, title: later.title }])
  }, [transcripts.data])
  const mergeRef = useRef<(recordings: [RecordingToMerge, RecordingToMerge]) => void>(() => {})

  const { newFolder, renameFolder, deleteFolder, dialogs: folderDialogs } = useFolderActions()
  const moveToFolder = useMoveRecordings()
  const [renamingFolderId, setRenamingFolderId] = useState<number | null>(null)

  // The menu of a recording in the sidebar, or of the recordings selected there. A right
  // click does not open it. With one new among them, all are marked read. Identify
  // speakers is there when none of them has speakers and each has speech, as in More.
  const rowMenu = useCallback((recordings: SidebarRecording[]) => {
    const several = recordings.length > 1
    const anyNew = recordings.some(recording => recording.isNew)
    const listed = recordings.map(recording => transcripts.data?.find(item => item.id === recording.id))
    const anyUnpinned = listed.some(item => item?.pinned == null)
    const withoutSpeakers = listed.every(item => item && !item.diarized && item.has_speech)
    return (
      <>
        <MenuAction icon="edit" disabled={several} onSelect={() => setRenamingId(recordings[0].id)}>Rename</MenuAction>
        <MenuAction
          icon="eye"
          onSelect={() => setOpened({ transcriptIds: recordings.map(recording => recording.id), opened: anyNew }, {
            onError: error => toast({ message: `Could not mark as ${anyNew ? 'read' : 'unread'}: ${error.message}`, type: 'error' }),
          })}
        >
          {anyNew ? 'Mark as read' : 'Mark as unread'}
        </MenuAction>
        <MenuAction
          icon="pin"
          onSelect={() => setPinned({ transcriptIds: recordings.map(recording => recording.id), pinned: anyUnpinned }, {
            onError: error => toast({ message: `Could not ${anyUnpinned ? 'pin' : 'unpin'}: ${error.message}`, type: 'error' }),
          })}
        >
          {anyUnpinned ? 'Pin' : 'Unpin'}
        </MenuAction>
        <MenuSub icon="folder" label="Move to folder">
          <RecordingFolderOptions ids={recordings.map(recording => recording.id)} onNewFolder={newFolder} />
        </MenuSub>
        <MenuDivider />
        <MenuAction icon="retry" onSelect={() => setToTranscribeAgain(recordings)}>Transcribe again</MenuAction>
        {withoutSpeakers && (
          <MenuAction icon="speakers" onSelect={() => identifySpeakers(listed.map(item => ({ id: item!.id, language: item!.language })))}>Identify speakers</MenuAction>
        )}
        <MenuDivider />
        {/* Unavailable, it can still be chosen from the keyboard and says why. */}
        <MenuAction
          icon="link"
          aria-disabled={listed.some(item => !item) || mergeRefusal(listed as TranscriptListItem[]) !== null || undefined}
          onSelect={() => askMerge(recordings.map(recording => recording.id))}
        >
          Merge recordings
        </MenuAction>
        <MenuAction icon="delete" onSelect={() => setToDelete(recordings.map(({ id, title }) => ({ id, title })))}>
          {several ? `Delete ${recordings.length} recordings` : 'Delete recording'}
        </MenuAction>
      </>
    )
  }, [setOpened, setPinned, transcripts.data, identifySpeakers, askMerge, newFolder])
  const renameDone = (id: number, typed: string | null) => {
    setRenamingId(null)
    const current = transcripts.data?.find(item => item.id === id)?.title ?? ''
    const next = typed === null ? null : titleToSave(typed, current)
    if (next) rename({ transcriptId: id, title: next }, { onError: error => toast({ message: `Failed to rename: ${error.message}`, type: 'error' }) })
  }
  const { change: changeSpeaker } = useSpeakerChange()
  const latestChange = useRef(changeSpeaker)
  latestChange.current = changeSpeaker
  const { element, width } = useWidth()
  const visible = visiblePanels(panels, width)
  const panelsArea = useRef<HTMLDivElement>(null)
  const stopMoving = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(stopMoving.current), [])
  const savedSidebarWidth = useSavedSidebarWidth()
  const savedInspectorWidth = useSavedInspectorWidth()
  // The right panel gives way first: the sidebar's width leaves it the rest.
  const sidebarWidth = shownSidebarWidth(savedSidebarWidth, width, visible.inspector)
  const inspectorWidth = shownInspectorWidth(savedInspectorWidth, width, visible.sidebar ? sidebarWidth : null)
  const draggedWidth = useRef(inspectorWidth)

  // On the element and not in state, as a move of a panel: the transcript does not render
  // for each pixel. The width is written once, when the mouse lets go.
  const showWidths = (sidebar: number, inspector: number) => {
    panelsArea.current!.style.setProperty('--sidebar-width', `${sidebar}px`)
    panelsArea.current!.style.setProperty('--inspector-width', `${inspector}px`)
  }
  const resizeInspector = (travel: number) => {
    draggedWidth.current = shownInspectorWidth(inspectorWidth - travel, width, visible.sidebar ? sidebarWidth : null)
    showWidths(sidebarWidth, draggedWidth.current)
  }
  // A wider sidebar takes the room of the centre, then of the right panel down to its
  // smallest; the right panel's saved width stays and comes back as the sidebar narrows.
  const resizeSidebar = (travel: number) => {
    draggedWidth.current = shownSidebarWidth(sidebarWidth + travel, width, visible.inspector)
    showWidths(draggedWidth.current, shownInspectorWidth(savedInspectorWidth, width, draggedWidth.current))
  }
  const stopResizing = () => showWidths(sidebarWidth, inspectorWidth)

  // A recording deleted elsewhere lets go: nothing of it stays on the screen or in the
  // cache, and the effect below opens another one. Any other one gone from the list
  // leaves the history of Back and Forward.
  const listedIds = useRef<number[] | null>(null)
  useEffect(() => {
    if (!transcripts.data) return
    const ids = transcripts.data.map(item => item.id)
    if (goneFromList(selectedId, listedIds.current, ids)) {
      queries.removeQueries({ queryKey: queryKeys.transcript(selectedId!) })
      queries.removeQueries({ queryKey: ['waveform', selectedId] })
    }
    for (const id of leftList(listedIds.current, ids)) select({ type: 'gone', id })
    listedIds.current = ids
  }, [transcripts.data, selectedId, queries])

  // With recordings there is always one open unless the user closed it: at startup
  // and after the open one is deleted, the last one opened that is left.
  const pickNeeded = needsPick(selection)
  useEffect(() => {
    if (!pickNeeded || !transcripts.data || recent.ids === null) return
    const next = pickRecording(transcripts.data, recent.ids)
    if (next !== null) select({ type: 'pick', id: next })
  }, [pickNeeded, transcripts.data, recent.ids])

  useEffect(() => {
    if (openRequest) openRecording(openRequest.id)
  }, [openRequest, openRecording])

  const { remember, prune } = recent
  useEffect(() => {
    if (selectedId !== null) remember(selectedId)
  }, [selectedId, remember])
  useEffect(() => {
    if (transcripts.data) prune(transcripts.data)
  }, [transcripts.data, prune])

  // On the element and not in state: the frames of this move are the last place for a render.
  const toggle = (panel: Panel) => {
    const area = panelsArea.current!
    if (!prefersReducedMotion()) {
      area.dataset.moving = ''
      clearTimeout(stopMoving.current)
      stopMoving.current = setTimeout(() => { delete area.dataset.moving }, MOVE_DURATION)
    }
    setPanels(current => togglePanel(current, panel, width))
  }

  // The inspector's two buttons each go as the panel moves, and the focus they had would
  // go with them. Focus from the keyboard goes on to the one that brings the panel back;
  // after a click there is no focus to keep.
  const focusNext = useRef<{ from: Element; to: string } | null>(null)
  const toggleInspector = () => {
    const from = document.activeElement
    if (from instanceof HTMLButtonElement && from.matches(':focus-visible')) focusNext.current = { from, to: visible.inspector ? 'Show inspector' : 'Close inspector' }
    toggle('inspector')
  }
  // Swaps the note and the transcript, each flying to the other's place (View
  // Transitions, as a change of theme): the transcript keeps the paragraph in view, and
  // the side it goes to opens on its tab, the right panel shown if it was closed or
  // gave way to the sidebar in a narrow window, at once rather than with its own move.
  const swap = () => {
    const area = panelsArea.current!
    const next = !notesInCentre
    const place = transcriptPlace(area)
    const apply = () => {
      setChosenInCentre(next)
      void settingsStore().patch({ notesInCentre: next })
      setNotesState({ id: noteOwner, tab: next ? 'transcript' : 'notes' })
      if (!visible.inspector) setPanels(current => togglePanel(current, 'inspector', width))
    }
    const settle = () => restoreTranscriptPlace(area, place)
    if (typeof document.startViewTransition !== 'function') {
      flushSync(apply)
      settle()
      return
    }
    area.dataset.swapping = ''
    const transition = document.startViewTransition(() => {
      flushSync(apply)
      settle()
    })
    // The turns around the place are drawn by now: they set where it is.
    void transition.finished.finally(() => {
      delete area.dataset.swapping
      settle()
    })
  }
  const latestSwap = useRef(swap)
  latestSwap.current = swap
  const onSwap = useCallback(() => latestSwap.current(), [])
  // The queue's plate in the title bar opens the sidebar and goes; focus from the
  // keyboard goes on to Toggle sidebar.
  const openQueue = () => {
    const from = document.activeElement
    if (from instanceof HTMLButtonElement && from.matches(':focus-visible')) focusNext.current = { from, to: 'Toggle sidebar' }
    toggle('sidebar')
  }
  // Quote: into the note, in the centre or in the Notes tab, opened for it, with the
  // right panel shown if it was closed or gave way to the sidebar in a narrow window.
  const quote = (quotes: NoteQuote[]) => {
    if (selectedId === null || quotes.length === 0) return
    setQuoting({ id: selectedId, quotes })
    if (noteInCentre) return
    setNotesState({ id: shownId, tab: 'notes' })
    if (!visible.inspector) toggle('inspector')
  }
  // A hit of the search: its recording opens as any other, so Back comes back here,
  // and the place in it shows once it is there. A hit shows where its note or transcript
  // is: in the centre, or in its tab of the right panel, shown as for a quote.
  const [searchJump, setSearchJump] = useState<SearchJump | null>(null)
  const openSearchHit = (target: SearchTarget) => {
    openRecording(target.recordingId)
    setSearchJump({ ...target, at: performance.now() })
    if (target.kind === 'title') return
    const inNote = target.kind === 'note'
    if (inNote === notesInCentre) return
    setNotesState({ id: target.recordingId, tab: inNote ? 'notes' : 'transcript' })
    if (!visible.inspector) toggle('inspector')
  }
  const latestSearchHit = useRef(openSearchHit)
  latestSearchHit.current = openSearchHit
  const onSearchHit = useCallback((target: SearchTarget) => latestSearchHit.current(target), [])
  useSearchJump(searchJump, shownId, element, playback)
  const latestQuote = useRef(quote)
  latestQuote.current = quote
  const onQuote = useCallback((quotes: NoteQuote[]) => latestQuote.current(quotes), [])
  // The opening panel stays hidden for the first frame of its move (visibility, which
  // cannot take focus), so the focus waits for it. Anything else taking the focus first wins.
  useEffect(() => {
    const next = focusNext.current
    focusNext.current = null
    const to = next && element.current?.querySelector<HTMLElement>(`button[aria-label="${next.to}"]:not([inert])`)
    if (!next || !to) return
    let frame = 0
    let frames = 0
    const tryFocus = () => {
      const now = document.activeElement
      if (now !== next.from && now !== document.body && now !== null) return
      returnFocus(to)
      if (document.activeElement !== to && ++frames < 30) frame = requestAnimationFrame(tryFocus)
    }
    tryFocus()
    return () => cancelAnimationFrame(frame)
  }, [visible.inspector, visible.sidebar])

  const selectedQueueRow = jobId ?? queue.data?.jobs.find(job => job.transcript_id !== null && job.transcript_id === selectedId)?.id ?? null
  // The jobs of the queue stand in the list (placeJobs()): new files at the top of This
  // week, a job over a finished recording (transcribed again, speakers identified) in the
  // recording's place until it is done or deleted.
  const queueRows = useQueueRows({ selectedJobId: selectedQueueRow, onSelectJob: selectQueued })
  const pinnedIds = useMemo(() => pinnedIdsOf(transcripts.data ?? []), [transcripts.data])
  const { mutate: reorderPinned } = useReorderPinned()
  const { mutate: reorderFolder } = useReorderFolder()
  // A recording dragged or moved a step in Pinned or in its folder: the whole order goes,
  // with those a job stands in for, and the pinned ones of the folder, in their places.
  const moveInList = (id: number, targetId: number, place: DropPlace) => {
    const folderId = pinnedIds.includes(id) ? null : transcripts.data?.find(item => item.id === id)?.folder_id ?? null
    const ids = folderId === null ? pinnedIds : inFolder(transcripts.data ?? [], folderId).map(item => item.id)
    const order = reorderIds(ids, id, targetId, place)
    if (order.every((other, i) => other === ids[i])) return
    const onError = (error: Error) => toast({ message: `Could not move: ${error.message}`, type: 'error' })
    if (folderId === null) reorderPinned(order, { onError })
    else reorderFolder({ folderId, transcriptIds: order }, { onError })
  }
  // The note open is saved first, so that the merge takes what was typed. The two say
  // Merging… until it is done; then the merged one opens, the later one gone from the
  // history as a deleted one is.
  mergeRef.current = async recordings => {
    const ids = recordings.map(recording => recording.id) as [number, number]
    await notesSaver.flush()
    try {
      const { id } = await mergeRecordings(ids)
      for (const other of ids) if (other !== id) select({ type: 'gone', id: other })
      openRecording(id)
      setPicked(null)
    } catch (error) {
      toast({ message: `Could not merge the recordings: ${(error as Error).message}`, type: 'error' })
    }
  }
  const placed = useMemo(() => {
    if (!transcripts.data || !speakers.data || !folders.data) return []
    return placeJobs(groupRecordings(transcripts.data, api.now(), { firstDay, pinnedIds, folders: sortedFolders }), queueRows.jobs)
  }, [api, transcripts.data, speakers.data, folders.data, sortedFolders, pinnedIds, firstDay, queueRows.jobs])
  const known = speakers.data
  const expandedFolders = useExpandedFolders()
  const sidebarRow = (row: ListRow) => (row.kind === 'job'
    ? { kind: 'slot' as const, key: row.job.id, selectable: true, row: (state: SidebarSlotState) => queueRows.rowOf(row.job, state) }
    : { id: row.item.id, title: row.item.title, speakers: stackSpeakers(row.item.speakers, known ?? []), isNew: !row.item.opened, folderId: row.item.folder_id, dateSection: dateSectionOf(row.item, api.now(), firstDay) })
  const sections: SidebarSection[] = placed.map(({ title, rows, folders: placedFolders }) => (placedFolders
    ? {
      title,
      action: <Tooltip text="New folder"><IconButton size="xs" icon="add" label="New folder" onClick={() => newFolder([])} /></Tooltip>,
      rows: placedFolders.map(({ folder, rows: inside }): SidebarFolder => ({ kind: 'folder', ...folder, expanded: expandedFolders.includes(folder.id), rows: inside.map(sidebarRow) })),
    }
    : { title, reorderable: title === 'Pinned', byDate: title !== 'Pinned', rows: rows.map(sidebarRow) }))
  // The job the centre shows, picked or of the open recording: the player follows it while it runs.
  const centreJobId = livePage ? null : jobId ?? (selectedId === null ? null : selectedQueueRow)
  // The sections the user folded, kept in the settings; the rows of a folded one cannot be selected.
  const collapsed = useCollapsedSections()
  const collapse = useCallback((title: string, fold: boolean) => {
    const others = savedCollapsed(settingsStore().current()?.collapsedSections).filter(other => other !== title)
    void settingsStore().patch({ collapsedSections: fold ? [...others, title] : others })
  }, [])
  // A recording opened in a folded section or folder, from search, Back or a toast, unfolds it,
  // once: as soon as the list has it, which may be later than it opens. So does the open
  // recording put into a folder or out of one: it stays in sight.
  const lastShown = useRef<number | null | undefined>(undefined)
  const shownFolder = transcripts.data?.find(item => item.id === shownId)?.folder_id ?? null
  const lastFolder = useRef(shownFolder)
  const unfoldFor = useRef<number | null>(null)
  useEffect(() => {
    if (lastShown.current !== shownId || lastFolder.current !== shownFolder) {
      lastShown.current = shownId
      lastFolder.current = shownFolder
      unfoldFor.current = shownId
    }
    const id = unfoldFor.current
    if (id === null || settingsStore().current() === null) return
    const holds = ({ rows }: { rows: ListRow[] }) => rows.some(row => (row.kind === 'recording' ? row.item.id : row.job.transcript_id) === id)
    const folder = placed.flatMap(section => section.folders ?? []).find(holds)?.folder
    const section = placed.find(other => holds(other) || (folder !== undefined && other.folders !== undefined))
    if (!section) return
    unfoldFor.current = null
    if (collapsed.includes(section.title)) collapse(section.title, false)
    if (folder && !expandedFolders.includes(folder.id)) expandFolder(folder.id, true)
  }, [shownId, shownFolder, placed, collapsed, collapse, expandedFolders])
  const listOrder = useMemo(() => placed.flatMap(section => (collapsed.includes(section.title) ? [] : shownRows(section, expandedFolders).flatMap(row => (row.kind === 'recording' ? [row.item.id] : [])))), [placed, collapsed, expandedFolders])
  const listedPicks = picked === null ? null : stillListed(listOrder, picked)
  const selectedIds = listedPicks ?? undefined
  // Those selected all went into a folded folder: the open row is selected alone again.
  const picksGone = !!picked?.length && listedPicks?.length === 0
  useEffect(() => { if (picksGone) setPicked(null) }, [picksGone])
  // Back to the open one alone is no selection of its own: Escape then closes it.
  const changeSelection = useCallback((ids: number[] | null) => {
    setPicked(ids !== null && ids.length === 1 && ids[0] === shownId ? null : ids)
  }, [shownId])
  // The jobs selected, of the sections not folded, without those gone from the queue: once
  // all of them went (removed, done), the open row is selected alone again.
  const jobOrder = useMemo(() => placed.flatMap(section => (collapsed.includes(section.title) ? [] : shownRows(section, expandedFolders).flatMap(row => (row.kind === 'job' ? [row.job.id] : [])))), [placed, collapsed, expandedFolders])
  const listedJobs = pickedJobs === null ? [] : stillListed(jobOrder, pickedJobs)
  const selectedJobIds = listedJobs.length === 0 ? undefined : listedJobs
  const changeJobSelection = useCallback((ids: string[] | null) => {
    setPickedJobs(ids !== null && ids.length === 1 && ids[0] === selectedQueueRow ? null : ids)
  }, [selectedQueueRow])

  const showAllSpeakers = useCallback(({ currentId, segmentStarts }: SpeakerMenuTarget) => {
    if (selectedId === null) return
    const transcriptId = selectedId
    setSpeakerRequest({
      transcriptId,
      speakerId: currentId,
      start: 'choose',
      onAssign: async target => { await latestChange.current({ transcriptId, fromSpeakerId: currentId, segmentStarts, target }) },
    })
  }, [selectedId])

  // Moving a panel asks nothing new of the transcript, and on a long recording it is the
  // most expensive thing to render.
  // Only an answer with no recordings is empty: loading and failing are the sidebar's to say.
  // A recording closed by the user leaves the same: how to make a new one (empty, above).
  // The note's title and the time of its clock: the recording's and its player, or before
  // there is one, the live recording's and the time since it started, or the job's and no
  // time at all.
  const shownTitle = jobId === null
    ? transcripts.data?.find(item => item.id === shownId)?.title
    : livePage ? recording.title : queue.data?.jobs.find(job => job.id === jobId)?.title
  const liveStartedAt = livePage && recording.phase === 'live' ? recording.startedAt : null
  const noteTime = useMemo<NoteTime>(() => (
    jobId === null ? { kind: 'player', playback } : livePage ? { kind: 'recording', startedAt: liveStartedAt } : { kind: 'none' }
  ), [jobId, livePage, liveStartedAt, playback])
  const quotesFor = (owner: NoteOwner | null) => (quoting !== null && quoting.id === owner ? quoting.quotes : null)
  const center = useMemo(
    () => {
      if (transcript) return transcript
      if (noteInCentre && noteOwner !== null) {
        return (
          <div data-swap="notes" className={styles.swapItem}>
            <EditorNotes
              owner={noteOwner}
              mode="expanded"
              title={shownTitle}
              saver={notesSaver}
              time={noteTime}
              quotes={quoting?.id === noteOwner ? quoting.quotes : null}
              onQuoted={quoted}
              onSwap={onSwap}
            />
          </div>
        )
      }
      if (jobId !== null) {
        return (
          <div data-swap="transcript" className={styles.swapItem}>
            {livePage ? <LiveRecordingPanel /> : <QueueJobPanel jobId={jobId} onGone={clearJob} />}
          </div>
        )
      }
      if (empty) return <EmptyState onOpenSettings={() => settingsDialog.open('models')} />
      return (
        <div data-swap="transcript" className={styles.swapItem}>
          <TranscriptPanel transcriptId={selectedId} playback={playback} highlight={highlight} onShowAllSpeakers={showAllSpeakers} onDelete={deleteOne} onQuote={onQuote} onNewFolder={newFolder} />
        </div>
      )
    },
    [transcript, jobId, livePage, clearJob, empty, selectedId, playback, highlight, showAllSpeakers, settingsDialog, onQuote, noteInCentre, noteOwner, shownTitle, notesSaver, noteTime, onSwap, deleteOne, quoting, quoted, newFolder],
  )
  // The second tab of the right panel: the note, or with the note in the centre the
  // transcript, or what stands for it before there is one.
  const notesTab = noteOwner === null || noteInCentre
    ? null
    : (
        <div data-swap="notes" className={styles.swapItem}>
          <EditorNotes
            owner={noteOwner}
            mode="tab"
            saver={notesSaver}
            time={noteTime}
            quotes={quotesFor(noteOwner)}
            onQuoted={quoted}
            onSwap={onSwap}
          />
        </div>
      )
  const transcriptTab = !noteInCentre
    ? undefined
    : jobId !== null
      ? (
          <div data-swap="transcript" className={styles.swapItem}>
            {livePage
              ? <LiveRecordingPanel placement="side" onSwap={onSwap} />
              : <QueueJobPanel jobId={jobId} onGone={clearJob} placement="side" onSwap={onSwap} />}
          </div>
        )
      : selectedId !== null
        ? (
            <div data-swap="transcript" className={styles.swapItem}>
              <TranscriptPanel transcriptId={selectedId} placement="side" playback={playback} highlight={highlight} onShowAllSpeakers={showAllSpeakers} onDelete={deleteOne} onQuote={onQuote} onSwap={onSwap} />
            </div>
          )
        : undefined

  // A refresh that fails leaves what was loaded on the screen.
  const failed = (transcripts.isError && !transcripts.data) || (speakers.isError && !speakers.data) || (folders.isError && !folders.data)
  const ready = transcripts.data && speakers.data && folders.data

  return (
    <div ref={element} className={styles.screen}>
      <Titlebar
        sidebarOpen={visible.sidebar}
        onToggleSidebar={() => toggle('sidebar')}
        canGoBack={canGoBack(selection)}
        canGoForward={canGoForward(selection)}
        onBack={goBack}
        onForward={goForward}
        inspectorOpen={visible.inspector}
        onOpenInspector={toggleInspector}
        onNewTranscription={newTranscription.openRecording}
        onOpenSettings={() => settingsDialog.open()}
        onOpenSpeakers={() => setSpeakersOpen(true)}
        status={<><LiveRecordingControl onOpen={showRecording} /><QueueTitlebarStatus shown={!visible.sidebar} onOpen={openQueue} /></>}
        search={<TitlebarSearch onOpenHit={onSearchHit} />}
      />
      <div
        ref={panelsArea}
        className={cx(styles.panels, !visible.sidebar && styles.noSidebar, !visible.inspector && styles.noInspector)}
        style={{ '--sidebar-width': `${sidebarWidth}px`, '--inspector-width': `${inspectorWidth}px` } as CSSProperties}
      >
        <aside aria-label="Recordings" inert={!visible.sidebar} className={cx(styles.slot, styles.sidebarSlot)}>
          <div className={styles.sidebar}>
            <Sidebar
              state={failed ? 'error' : ready ? 'ready' : 'loading'}
              sections={sections}
              currentId={shownId}
              onOpen={openRecording}
              selectedIds={selectedIds}
              onSelectionChange={changeSelection}
              currentSlotKey={selectedQueueRow}
              selectedSlotKeys={selectedJobIds}
              onSlotSelectionChange={changeJobSelection}
              rowMenu={rowMenu}
              renamingId={renamingId}
              onRenameDone={renameDone}
              collapsed={collapsed}
              onCollapsedChange={collapse}
              onMove={moveInList}
              onMerge={(id, targetId) => askMerge([id, targetId])}
              mergingIds={mergingIds}
              onFolderExpandedChange={expandFolder}
              folderMenu={folder => (
                <>
                  <MenuAction icon="edit" onSelect={() => setRenamingFolderId(folder.id)}>Rename</MenuAction>
                  <MenuDivider />
                  <MenuAction icon="delete" onSelect={() => deleteFolder(folder)}>Delete folder</MenuAction>
                </>
              )}
              renamingFolderId={renamingFolderId}
              onFolderRenameDone={(id, typed) => {
                setRenamingFolderId(null)
                renameFolder(id, typed)
              }}
              onMoveToFolder={(ids, folderId, at) => { void moveToFolder(ids, folderId, at) }}
              onMoveOut={ids => { void moveToFolder(ids, null) }}
              top={<LiveRecordingSection selected={livePage} onOpen={showRecording} />}
              onRetry={() => {
                if (transcripts.isError) transcripts.refetch()
                if (speakers.isError) speakers.refetch()
                if (folders.isError) folders.refetch()
              }}
            />
          </div>
        </aside>
        <main aria-label="Transcript" className={cx(styles.panel, styles.center)}>{center}</main>
        <section aria-label="Inspector" inert={!visible.inspector} className={cx(styles.slot, styles.inspectorSlot)}>
          <div className={cx(styles.panel, styles.inspector)}>
            {inspector ?? (
              <InspectorPanel
                transcriptId={shownId}
                playback={playback}
                open={visible.inspector}
                onClose={toggleInspector}
                onChooseSpeaker={setSpeakerRequest}
                initialSpeakerId={initialSpeakerId}
                highlight={highlight}
                notes={notesTab}
                transcriptTab={transcriptTab}
                tab={notesView.tab}
                onTabChange={setInspectorTab}
                beforeTranscript={jobId !== null}
              />
            )}
          </div>
        </section>
        {visible.sidebar && (
          <PanelResizer
            className={styles.sidebarResizer}
            label="Resize sidebar"
            onResize={resizeSidebar}
            onResizeEnd={() => { void settingsStore().patch({ sidebarWidth: draggedWidth.current }) }}
            onResizeCancel={stopResizing}
          />
        )}
        {visible.inspector && (
          <PanelResizer
            className={styles.inspectorResizer}
            label="Resize inspector"
            onResize={resizeInspector}
            onResizeEnd={() => { void settingsStore().patch({ inspectorWidth: draggedWidth.current }) }}
            onResizeCancel={stopResizing}
          />
        )}
        <section aria-label="Player" className={cx(styles.panel, styles.player)}>{player ?? <EditorPlayer transcriptId={shownId} playback={playback} highlight={highlight} jobId={centreJobId} />}</section>
      </div>
      {speakerDialog.value && (
        <SpeakerDialogs
          key={speakerDialog.key}
          request={speakerDialog.value}
          open={speakerDialog.open}
          onClose={() => setSpeakerRequest(null)}
          onExited={speakerDialog.exited}
        />
      )}
      <NewRecordingDialog {...newTranscription.record} />
      <ImportDialog {...newTranscription.importer} />
      <StopRecordingDialog open={askStop} onClose={closeAskStop} />
      {queueRows.dialogs}
      {folderDialogs}
      {speakersWindow.value && (
        <SpeakersDialog
          key={speakersWindow.key}
          open={speakersWindow.open}
          playback={playback}
          onClose={() => setSpeakersOpen(false)}
          onExited={speakersWindow.exited}
          onOpenRecording={openRecording}
        />
      )}
      {transcribeAgainDialog.value && (
        <TranscribeAgain
          key={transcribeAgainDialog.key}
          recordings={transcribeAgainDialog.value}
          open={transcribeAgainDialog.open}
          onClose={() => setToTranscribeAgain(null)}
          onExited={transcribeAgainDialog.exited}
        />
      )}
      {mergeDialog.value && (
        <MergeRecordingsDialog
          key={mergeDialog.key}
          recordings={mergeDialog.value}
          open={mergeDialog.open}
          onMerge={recordings => void mergeRef.current(recordings)}
          onClose={() => setToMerge(null)}
          onExited={mergeDialog.exited}
        />
      )}
      {deleteDialog.value && (
        <DeleteRecordingDialog
          key={deleteDialog.key}
          recordings={deleteDialog.value}
          open={deleteDialog.open}
          // Others than the open one leave it open; the selection goes with them.
          onDeleted={ids => {
            for (const id of ids) select({ type: 'gone', id })
            setPicked(null)
          }}
          onClose={() => setToDelete(null)}
          onExited={deleteDialog.exited}
        />
      )}
    </div>
  )
}
