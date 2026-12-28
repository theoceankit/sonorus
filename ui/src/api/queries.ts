import { keepPreviousData, useInfiniteQuery, useMutation, useMutationState, useQuery, useQueryClient, type Query, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import type { JSONContent } from '@tiptap/react'
import { rewriteMentions, type MentionChange } from '../components/NoteEditor/note-content'
import { useApi } from './ApiProvider'
import { ApiError, type ApiClient, type SearchParams, type SpeakerAssignment, type SpeakerUndo, type TranscribeAgain, type WaveformStretch } from './client'
import type { Folder, HandleFormat, RecordingEventKey, Highlight, HighlightPoint, Note, NoteDocument, NoteOwner, QueueJob, QueueSnapshot, TextFragment, QueueJobUpdate, QueueStartMode, QueueUpdate, Speaker, SpeakerCreate, SpeakerUpdate, Transcript, TranscriptListItem } from './types'
import { withTextEvent } from './job-text'
import { withFolder, withFolderOrder } from './folders'
import { withPinOrder, withPins } from './pins'
import { announceMentionChange } from './note-mentions'

// Everything below a transcript starts with its key, so invalidating
// queryKeys.transcripts reaches the list, the details and the candidates.
export const queryKeys = {
  transcripts: ['transcripts'],
  transcript: (id: number) => ['transcripts', id],
  candidates: (id: number) => ['transcripts', id, 'candidates'],
  // Under the transcript: what changes its text or replaces it changes them too.
  highlights: (id: number) => ['transcripts', id, 'highlights'],
  folders: ['folders'],
  // Not under the transcript: a refresh of the list must not load the note again
  // under the text being typed.
  notes: ['note'],
  // A recording's by its id, a job's by its id (NoteOwner).
  note: (owner: NoteOwner) => ['note', owner],
  speakers: ['speakers'],
  sample: (speakerId: string, transcriptId?: number) => ['speakers', speakerId, 'sample', transcriptId],
  speakerTranscripts: (speakerId: string) => ['speakers', speakerId, 'transcripts'],
  // Under the speakers: a speaker named, renamed or gone changes what is free.
  handleSuggestion: (name: string, exclude?: string) => ['speakers', 'handle-suggestion', name, exclude],
  handleFormat: ['handleFormat'],
  mcp: ['mcp'],
  calendars: ['calendars'],
  calendarEvents: (from: string, to: string) => ['calendars', 'events', from, to],
  // Not under the transcript: edits never change the audio.
  waveform: (id: number, { bars, start, end }: WaveformStretch) => ['waveform', id, bars, start, end],
  queue: ['queue'],
  jobText: (jobId: string) => ['jobText', jobId],
  // The live recording's text from its light pass, as WS /ws/queue brings it.
  recordingText: ['recordingText'],
  jobLiveText: (jobId: string) => ['jobLiveText', jobId],
  jobWaveform: (jobId: string, bars: number) => ['jobWaveform', jobId, bars],
  models: ['models'],
  // Under the models: what changes them (a download, a delete) may make the folder.
  modelsFolder: ['models', 'folder'],
  captureSources: ['captureSources'],
  micInputs: ['micInputs'],
  micWatch: ['micWatch'],
  connected: ['connected'],
  // Read only while the search panel is open: stale at once, so opening it again
  // asks again, after whatever was edited meanwhile.
  search: ({ q, speaker, from, to, sort }: SearchFilters) => ['search', q, speaker ?? null, from ?? null, to ?? null, sort ?? null],
} satisfies Record<string, QueryKey | ((...args: never[]) => QueryKey)>

export type SearchFilters = Omit<SearchParams, 'limit' | 'offset'>

// Recordings come in pages of this many.
export const SEARCH_PAGE = 20

// What the query and filters find, a page at a time. Under two characters, a speaker
// or a date alone asks for the recordings it keeps, newest first, with no order to
// give; with neither, and while the panel is closed, nothing is asked for. A new query
// keeps the last results on the screen until its own come.
export function useSearch(filters: SearchFilters, open: boolean) {
  const api = useApi()
  const q = filters.q.trim()
  const words = q.length >= 2
  const { sort, ...rest } = filters
  const params: SearchFilters = words ? { ...filters, q } : { ...rest, q: '' }
  const filtered = !!(filters.speaker || filters.from || filters.to)
  return useInfiniteQuery({
    queryKey: queryKeys.search(params),
    queryFn: ({ pageParam }) => api.search({ ...params, limit: SEARCH_PAGE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((count, page) => count + page.recordings.length, 0)
      return loaded < last.total_recordings && last.recordings.length > 0 ? loaded : undefined
    },
    enabled: open && (words || filtered),
    placeholderData: keepPreviousData,
  })
}

export function useTranscripts() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.transcripts, queryFn: () => api.listTranscripts() })
}

// In the order they were made; sortFolders() gives the one to show.
export function useFolders() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.folders, queryFn: () => api.listFolders() })
}

// With no id nothing is asked for: no recording is open.
export function useTranscript(id: number | null) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.transcript(id ?? -1),
    queryFn: () => api.getTranscript(id!),
    enabled: id !== null,
  })
}

export function useSpeakerCandidates(id: number | null) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.candidates(id ?? -1),
    queryFn: () => api.getSpeakerCandidates(id!),
    enabled: id !== null,
  })
}

// With no recording or no length yet nothing is asked for. The levels of a
// recording never change.
export function useWaveform(id: number | null, stretch: WaveformStretch) {
  const api = useApi()
  const key = queryKeys.waveform(id ?? -1, stretch)
  return useQuery({
    queryKey: key,
    queryFn: () => api.getWaveform(id!, stretch),
    enabled: id !== null && stretch.bars > 0 && stretch.end > stretch.start,
    staleTime: Infinity,
    // A waveform that changed width keeps the levels of the same stretch, for its old
    // bars, until those of its new ones come; never those of another recording or stretch.
    placeholderData: (previous, previousQuery) => (previousQuery && sameStretch(previousQuery.queryKey, key) ? previous : undefined),
  })
}

// Two waveform keys that differ in the number of bars at most.
function sameStretch(a: QueryKey, b: QueryKey) {
  const [kind, id, , start, end] = a
  return kind === b[0] && id === b[1] && start === b[3] && end === b[4]
}

export function useSpeakers() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.speakers, queryFn: () => api.listSpeakers() })
}

// The handle a speaker named name would get: numbered when taken. exclude: the
// speaker being edited. Asked for on every change of the name, so the handle keeps up
// with the typing (the backend is local); until the answer comes the last one stays.
// Nothing is asked for a blank name or while disabled.
export function useHandleSuggestion(name: string, exclude?: string, enabled = true) {
  const api = useApi()
  const trimmed = name.trim()
  return useQuery({
    queryKey: queryKeys.handleSuggestion(trimmed, exclude),
    queryFn: () => api.getHandleSuggestion(trimmed, exclude),
    enabled: enabled && trimmed !== '',
    placeholderData: previous => previous,
  })
}

export function useHandleFormat() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.handleFormat, queryFn: () => api.getHandleFormat() })
}

export function useSetHandleFormat() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (format: HandleFormat) => api.setHandleFormat(format),
    onSuccess: format => {
      queries.setQueryData(queryKeys.handleFormat, format)
      void queries.invalidateQueries({ queryKey: ['speakers', 'handle-suggestion'] })
    },
  })
}

export function useMcp() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.mcp, queryFn: () => api.getMcp() })
}

export function useSetMcpEnabled() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => api.setMcpEnabled(enabled),
    onSuccess: mcp => queries.setQueryData(queryKeys.mcp, mcp),
  })
}

export function useReplaceMcpKey() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: () => api.replaceMcpKey(),
    onSuccess: mcp => queries.setQueryData(queryKeys.mcp, mcp),
  })
}

// The calendars the user added, read again whenever one changes (calendars_changed:
// a refresh in the background, a change in another window) and after a reconnection.
export function useCalendars() {
  const api = useApi()
  const queries = useQueryClient()
  useEffect(() => api.subscribeAppEvents(event => {
    if (event.type === 'calendars_changed' || event.type === 'connected') {
      void queries.invalidateQueries({ queryKey: queryKeys.calendars })
    }
  }), [api, queries])
  return useQuery({ queryKey: queryKeys.calendars, queryFn: () => api.listCalendars() })
}

// The cached events that overlap [from, to) (ISO 8601 with offset), read again when a
// calendar changes. Off while enabled is false, as before a window opens.
export function useCalendarEvents(from: string, to: string, enabled = true) {
  const api = useApi()
  const queries = useQueryClient()
  useEffect(() => api.subscribeAppEvents(event => {
    if (event.type === 'calendars_changed' || event.type === 'connected') {
      void queries.invalidateQueries({ queryKey: queryKeys.calendars })
    }
  }), [api, queries])
  return useQuery({ queryKey: queryKeys.calendarEvents(from, to), queryFn: () => api.listCalendarEvents(from, to), enabled })
}

// Link to event and Change event; the list and the recording are read again.
export function useLinkEvent() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ transcriptId, event }: { transcriptId: number; event: RecordingEventKey }) => api.linkEvent(transcriptId, event),
    onSettled: () => queries.invalidateQueries({ queryKey: queryKeys.transcripts }),
  })
}

export function useUnlinkEvent() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (transcriptId: number) => api.unlinkEvent(transcriptId),
    onSettled: () => queries.invalidateQueries({ queryKey: queryKeys.transcripts }),
  })
}

export function useRenameCalendar() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.renameCalendar(id, name),
    onSettled: () => queries.invalidateQueries({ queryKey: queryKeys.calendars }),
  })
}

export function useSpeakerSample(speakerId: string, transcriptId?: number) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.sample(speakerId, transcriptId),
    queryFn: () => api.getSpeakerSample(speakerId, transcriptId),
  })
}

// The recordings a speaker talks in. With no speaker nothing is asked for.
export function useSpeakerTranscripts(speakerId: string | null) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.speakerTranscripts(speakerId ?? ''),
    queryFn: () => api.listSpeakerTranscripts(speakerId!),
    enabled: speakerId !== null,
  })
}

// The catalog with what is downloaded. A screen that shows it asks again when it
// opens: models come and go in Settings.
export function useModels() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.models, queryFn: () => api.listModels(), refetchOnMount: 'always' })
}

export function useModelsFolder() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.modelsFolder, queryFn: () => api.getModelsFolder() })
}

export function useQueue() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.queue, queryFn: () => api.getQueue() })
}

// The text Whisper has made so far for a running job, as WS /ws/queue brings it
// (useQueueEventsSync): never asked for, only filled in.
export function useJobText(jobId: string | null): readonly TextFragment[] {
  const { data } = useQuery({
    queryKey: queryKeys.jobText(jobId ?? ''),
    queryFn: () => [] as TextFragment[],
    enabled: false,
    staleTime: Infinity,
  })
  return jobId === null ? NO_TEXT : data ?? NO_TEXT
}
const NO_TEXT: readonly TextFragment[] = []

// The live recording's text so far, from its light pass, as WS /ws/queue brings it.
export function useRecordingText(): readonly TextFragment[] {
  const { data } = useQuery({
    queryKey: queryKeys.recordingText,
    queryFn: () => [] as TextFragment[],
    enabled: false,
    staleTime: Infinity,
  })
  return data ?? NO_TEXT
}

// The text the light pass of a live recording made, kept with the job it became; asked
// for only for a job that has it.
export function useJobLiveText(job: { id: string; has_live_text: boolean } | null): readonly TextFragment[] {
  const api = useApi()
  const { data } = useQuery({
    queryKey: queryKeys.jobLiveText(job?.id ?? ''),
    queryFn: () => api.getJobLiveText(job!.id),
    enabled: !!job?.has_live_text,
    staleTime: Infinity,
  })
  return job?.has_live_text ? data ?? NO_TEXT : NO_TEXT
}

// The waveform of a job's audio and its length, for the player while the job runs.
export function useJobWaveform(jobId: string | null, bars: number) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.jobWaveform(jobId ?? '', bars),
    queryFn: () => api.getJobWaveform(jobId!, bars),
    enabled: jobId !== null && bars > 0,
    staleTime: Infinity,
    // The levels of the same job for the bars there were, until those of the new ones come.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === jobId ? previous : undefined),
  })
}

// The system audio sources, asked for only while enabled, and again each time a screen
// that shows them mounts: an output device may have come or gone.
export function useCaptureSources(enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.captureSources, queryFn: () => api.listCaptureSources(), refetchOnMount: 'always', enabled })
}

// The microphones, asked for only while enabled, and again each time a screen that
// shows them mounts: a microphone may have come or gone.
// Asked once: what the system can tell does not change while the app runs.
export function useMicWatch() {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.micWatch, queryFn: () => api.getMicWatch(), staleTime: Infinity })
}

export function useMicInputs(enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: queryKeys.micInputs, queryFn: () => api.listMicInputs(), refetchOnMount: 'always', enabled })
}

// Whether WS /ws/queue is up, kept by useQueueEventsSync.
export function useBackendConnected(): boolean {
  return useQuery({ queryKey: queryKeys.connected, queryFn: () => true, initialData: true, staleTime: Infinity }).data
}

const refreshTranscripts = (queries: QueryClient) => queries.invalidateQueries({ queryKey: queryKeys.transcripts })

const refreshTranscriptsAndSpeakers = (queries: QueryClient) => Promise.all([
  refreshTranscripts(queries),
  queries.invalidateQueries({ queryKey: queryKeys.speakers }),
])

export function useUpdateTranscriptTitle() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ transcriptId, title }: { transcriptId: number; title: string }) => api.updateTranscriptTitle(transcriptId, title),
    // The new title shows at once and goes back if the request fails.
    onMutate: async ({ transcriptId, title }) => {
      await queries.cancelQueries({ queryKey: queryKeys.transcripts })
      const before = queries.getQueryData<Transcript>(queryKeys.transcript(transcriptId))
      const listBefore = queries.getQueryData<TranscriptListItem[]>(queryKeys.transcripts)
      if (before) queries.setQueryData(queryKeys.transcript(transcriptId), { ...before, title })
      if (listBefore) queries.setQueryData(queryKeys.transcripts, listBefore.map(item => (item.id === transcriptId ? { ...item, title } : item)))
      return { before, listBefore }
    },
    onError: (_error, { transcriptId }, context) => {
      if (context?.before) queries.setQueryData(queryKeys.transcript(transcriptId), context.before)
      if (context?.listBefore) queries.setQueryData(queryKeys.transcripts, context.listBefore)
    },
    onSettled: () => refreshTranscripts(queries),
  })
}

// Called by the panel that shows a recording, with whether it has loaded. The dot
// goes at once and nothing is said if the request fails. Asked once per opening:
// after a failure the list says not opened again, and it would ask forever.
export function useMarkOpened(transcriptId: number | null, loaded: boolean) {
  const api = useApi()
  const queries = useQueryClient()
  const item = useTranscripts().data?.find(row => row.id === transcriptId)
  const asked = useRef<number | null>(null)

  useEffect(() => {
    if (transcriptId === null || !loaded || !item || asked.current === transcriptId) return
    // Also when it was opened before: one marked unread while open keeps its dot.
    asked.current = transcriptId
    if (item.opened) return
    queries.setQueryData<TranscriptListItem[]>(queryKeys.transcripts, items => items?.map(row => (row.id === transcriptId ? { ...row, opened: true } : row)))
    // Only the list: the key as a prefix would load the recording again.
    void api.markTranscriptOpened(transcriptId).catch(() => {}).finally(() => queries.invalidateQueries({ queryKey: queryKeys.transcripts, exact: true }))
  }, [api, queries, transcriptId, loaded, item])

  useEffect(() => {
    if (asked.current !== transcriptId) asked.current = null
  }, [transcriptId])
}

// Mark as read or unread, for one recording or several: all change at once and all go
// back if the request fails.
export function useSetOpened() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ transcriptIds, opened }: { transcriptIds: number[]; opened: boolean }) => api.setTranscriptsOpened(transcriptIds, opened),
    onMutate: async ({ transcriptIds, opened }) => {
      await queries.cancelQueries({ queryKey: queryKeys.transcripts, exact: true })
      const listBefore = queries.getQueryData<TranscriptListItem[]>(queryKeys.transcripts)
      if (listBefore) queries.setQueryData(queryKeys.transcripts, listBefore.map(item => (transcriptIds.includes(item.id) ? { ...item, opened } : item)))
      return { listBefore }
    },
    onError: (_error, _variables, context) => {
      if (context?.listBefore) queries.setQueryData(queryKeys.transcripts, context.listBefore)
    },
    // Only the list: the key as a prefix would load the recording again.
    onSettled: () => queries.invalidateQueries({ queryKey: queryKeys.transcripts, exact: true }),
  })
}

// Pin or Unpin, for one recording or several, the order of Pinned, a move to a folder and
// the order there: the list changes at once and goes back if the request fails. The
// requests go one after another, as the changes were made: sent together, the backend
// could keep the older of two orders. While a later change waits, the list is neither put
// back nor read again, either of which would show an order without it; the last one reads
// what the backend has.
const PLACES_KEY = ['places']

function useChangeList<V>(send: (api: ApiClient, variables: V) => Promise<void>, change: (list: TranscriptListItem[], variables: V) => TranscriptListItem[]) {
  const api = useApi()
  const queries = useQueryClient()
  // The change that is ending still counts itself.
  const isLast = () => queries.isMutating({ mutationKey: PLACES_KEY }) === 1
  return useMutation({
    mutationKey: PLACES_KEY,
    scope: { id: 'places' },
    mutationFn: (variables: V) => send(api, variables),
    onMutate: async (variables: V) => {
      await queries.cancelQueries({ queryKey: queryKeys.transcripts, exact: true })
      const listBefore = queries.getQueryData<TranscriptListItem[]>(queryKeys.transcripts)
      if (listBefore) queries.setQueryData(queryKeys.transcripts, change(listBefore, variables))
      return { listBefore }
    },
    onError: (_error, _variables, context) => {
      if (context?.listBefore && isLast()) queries.setQueryData(queryKeys.transcripts, context.listBefore)
    },
    // Only the list: the key as a prefix would load the recording again.
    onSettled: () => (isLast() ? queries.invalidateQueries({ queryKey: queryKeys.transcripts, exact: true }) : undefined),
  })
}

export function useSetPinned() {
  return useChangeList<{ transcriptIds: number[]; pinned: boolean }>(
    (api, { transcriptIds, pinned }) => api.setTranscriptsPinned(transcriptIds, pinned),
    (list, { transcriptIds, pinned }) => withPins(list, transcriptIds, pinned),
  )
}

// Every pinned recording, top first.
export function useReorderPinned() {
  return useChangeList<readonly number[]>(
    (api, ids) => api.reorderPinned(ids),
    (list, ids) => withPinOrder(list, ids),
  )
}

// Into a folder, or out of the one each is in (null); with order, every recording then
// in the folder, top first, to a place there.
export function useMoveToFolder() {
  return useChangeList<{ transcriptIds: number[]; folderId: number | null; order?: readonly number[] }>(
    async (api, { transcriptIds, folderId, order }) => {
      await api.setTranscriptsFolder(transcriptIds, folderId)
      if (order && folderId !== null) await api.reorderFolder(folderId, order)
    },
    (list, { transcriptIds, folderId, order }) => withFolderOrder(withFolder(list, transcriptIds, folderId), order ?? []),
  )
}

// Every recording in the folder, pinned ones too, top first.
export function useReorderFolder() {
  return useChangeList<{ folderId: number; transcriptIds: readonly number[] }>(
    (api, { folderId, transcriptIds }) => api.reorderFolder(folderId, transcriptIds),
    (list, { transcriptIds }) => withFolderOrder(list, transcriptIds),
  )
}

const refreshFolders = (queries: QueryClient) => Promise.all([
  queries.invalidateQueries({ queryKey: queryKeys.folders }),
  queries.invalidateQueries({ queryKey: queryKeys.transcripts, exact: true }),
])

// A new folder and the recordings that go into it. It shows once it is made: its id is
// the backend's to give.
export function useCreateFolder() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ name, transcriptIds }: { name: string; transcriptIds: number[] }) => api.createFolder(name, transcriptIds),
    onSuccess: (folder, { transcriptIds }) => {
      queries.setQueryData<Folder[]>(queryKeys.folders, folders => folders && [...folders.filter(other => other.id !== folder.id), folder])
      queries.setQueryData<TranscriptListItem[]>(queryKeys.transcripts, items => items && withFolder(items, transcriptIds, folder.id))
    },
    onSettled: () => { void refreshFolders(queries) },
  })
}

// The new name shows at once and goes back if it is refused.
export function useRenameFolder() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ folderId, name }: { folderId: number; name: string }) => api.renameFolder(folderId, name),
    onMutate: async ({ folderId, name }) => {
      await queries.cancelQueries({ queryKey: queryKeys.folders })
      const before = queries.getQueryData<Folder[]>(queryKeys.folders)
      queries.setQueryData<Folder[]>(queryKeys.folders, folders => folders?.map(folder => (folder.id === folderId ? { ...folder, name } : folder)))
      return { before }
    },
    onError: (_error, _variables, context) => {
      if (context?.before) queries.setQueryData(queryKeys.folders, context.before)
    },
    onSettled: () => queries.invalidateQueries({ queryKey: queryKeys.folders }),
  })
}

// Its recordings stay, in no folder.
export function useDeleteFolder() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (folderId: number) => api.deleteFolder(folderId),
    onSuccess: (_result, folderId) => {
      queries.setQueryData<Folder[]>(queryKeys.folders, folders => folders?.filter(folder => folder.id !== folderId))
      queries.setQueryData<TranscriptListItem[]>(queryKeys.transcripts, items => items?.map(item => (item.folder_id === folderId ? { ...item, folder_id: null, folder_position: null } : item)))
    },
    onSettled: () => { void refreshFolders(queries) },
  })
}

// One recording or several, all or none. One already gone counts as deleted.
export function useDeleteTranscripts() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (transcriptIds: number[]) => api.deleteTranscripts(transcriptIds),
    // Not waiting for the refresh, and not asking for the deleted recordings again:
    // the open one is still open until the caller closes it, and would only answer 404.
    onSuccess: (_result, transcriptIds) => {
      queries.setQueryData<TranscriptListItem[]>(queryKeys.transcripts, items => items?.filter(item => !transcriptIds.includes(item.id)))
      for (const id of transcriptIds) queries.removeQueries({ queryKey: queryKeys.note(id) })
      void queries.invalidateQueries({ queryKey: queryKeys.transcripts, predicate: query => !transcriptIds.includes(query.queryKey[1] as number) })
      void queries.invalidateQueries({ queryKey: queryKeys.speakers })
    },
  })
}

const MERGE_KEY = ['merge']

// Two recordings made one (POST /transcripts/merge): the later one leaves the list and
// the cache, the earlier one is read again with both parts, and so are the speakers,
// whose voices are recomputed.
export function useMergeRecordings() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationKey: MERGE_KEY,
    mutationFn: (transcriptIds: [number, number]) => api.mergeTranscripts(transcriptIds),
    onSuccess: async ({ id }, transcriptIds) => {
      const gone = transcriptIds.filter(other => other !== id)
      queries.setQueryData<TranscriptListItem[]>(queryKeys.transcripts, items => items?.filter(item => !gone.includes(item.id)))
      for (const other of gone) {
        queries.removeQueries({ queryKey: queryKeys.transcript(other) })
        queries.removeQueries({ queryKey: queryKeys.note(other) })
        queries.removeQueries({ queryKey: ['waveform', other] })
      }
      queries.removeQueries({ queryKey: ['waveform', id] })
      void queries.invalidateQueries({ queryKey: queryKeys.speakers })
      void queries.invalidateQueries({ queryKey: queryKeys.note(id) })
      await queries.invalidateQueries({ queryKey: queryKeys.transcripts })
    },
  })
}

// The recordings a merge is on its way for: they say so in the sidebar and cannot be
// changed meanwhile.
export function useMergingIds(): number[] {
  return useMutationState({
    filters: { mutationKey: MERGE_KEY, status: 'pending' },
    select: mutation => mutation.state.variables as [number, number],
  }).flat()
}

// A note's owner is a job (its id, a string) until its transcript takes the note.
export const isJobNote = (owner: NoteOwner): owner is string => typeof owner === 'string'

// The note of a recording or of a new file in the queue, from its route.
export function readNote(api: ApiClient, owner: NoteOwner): Promise<Note> {
  return isJobNote(owner) ? api.getJobNote(owner) : api.getNote(owner)
}

// The note of a recording, or of a job before its recording. The cache holds what the
// editor has, saved or not (useKeepNote), so it is never asked for again while it is open.
export function useNote(owner: NoteOwner | null) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.note(owner ?? -1),
    queryFn: () => readNote(api, owner!),
    enabled: owner !== null,
    staleTime: Infinity,
    gcTime: Infinity,
  })
}

// The note once, for an export: what the cache holds, saved or not, else from the backend.
export function useReadNote() {
  const api = useApi()
  const queries = useQueryClient()
  return useCallback((id: number) => queries.fetchQuery({
    queryKey: queryKeys.note(id),
    queryFn: () => api.getNote(id),
    staleTime: Infinity,
    gcTime: Infinity,
  }), [api, queries])
}

// The editor's document, kept as the note of the recording at once: the note opens
// with it in the tab or expanded, whether or not it has been saved yet.
export function useKeepNote() {
  const queries = useQueryClient()
  return useCallback((owner: NoteOwner, content: NoteDocument) => {
    queries.setQueryData<Note>(queryKeys.note(owner), before => ({
      content, updated_at: before?.updated_at ?? null, version: before?.version ?? null, writer: before?.writer ?? null,
    }))
  }, [queries])
}

// Saves the note from version (null: there was none), or deletes it when empty, and
// says so in the list. Resolves with the new version, null when deleted; a 409
// note_version_conflict when the note has changed since version.
export function useWriteNote() {
  const api = useApi()
  const queries = useQueryClient()
  return useCallback(async (owner: NoteOwner, content: NoteDocument | null, version: number | null) => {
    let saved: number | null = null
    if (isJobNote(owner)) {
      if (content) saved = (await api.saveJobNote(owner, content, version)).version
      else await api.deleteJobNote(owner, version)
    } else {
      if (content) saved = (await api.saveNote(owner, content, version)).version
      else await api.deleteNote(owner, version)
    }
    setHasNote(queries, owner, content !== null)
    return saved
  }, [api, queries])
}

// Whether a recording has a note, in the list, or a job in the queue, as a write here or
// elsewhere left it.
export function setHasNote(queries: QueryClient, owner: NoteOwner, hasNote: boolean) {
  if (isJobNote(owner)) {
    queries.setQueryData<QueueSnapshot>(queryKeys.queue, snapshot => snapshot && ({
      ...snapshot, jobs: snapshot.jobs.map(job => (job.id === owner ? { ...job, has_note: hasNote } : job)),
    }))
    return
  }
  queries.setQueryData<TranscriptListItem[]>(queryKeys.transcripts, items => items?.map(item => (
    item.id === owner ? { ...item, has_note: hasNote } : item
  )))
}

export function useUpdateSegmentText() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ transcriptId, segmentStart, text }: { transcriptId: number; segmentStart: number; text: string }) =>
      api.updateSegmentText(transcriptId, segmentStart, text),
    // The new text shows at once and goes back if the request fails.
    onMutate: async ({ transcriptId, segmentStart, text }) => {
      await queries.cancelQueries({ queryKey: queryKeys.transcript(transcriptId) })
      const before = queries.getQueryData<Transcript>(queryKeys.transcript(transcriptId))
      if (before) {
        queries.setQueryData(queryKeys.transcript(transcriptId), {
          ...before,
          segments: before.segments.map(segment => (segment.start === segmentStart ? { ...segment, text } : segment)),
        })
      }
      // Its words are counted anew, so its highlights wait for the backend's answer
      // rather than land on other words for a moment.
      await queries.cancelQueries({ queryKey: queryKeys.highlights(transcriptId) })
      const highlights = queries.getQueryData<Highlight[]>(queryKeys.highlights(transcriptId))
      if (highlights) {
        queries.setQueryData(queryKeys.highlights(transcriptId), highlights.map(highlight => ({
          ...highlight, pieces: highlight.pieces.filter(piece => piece.segment_start !== segmentStart),
        })).filter(highlight => highlight.pieces.length > 0))
      }
      return { before, highlights }
    },
    onError: (_error, { transcriptId }, context) => {
      if (context?.before) queries.setQueryData(queryKeys.transcript(transcriptId), context.before)
      if (context?.highlights) queries.setQueryData(queryKeys.highlights(transcriptId), context.highlights)
    },
    onSettled: () => refreshTranscripts(queries),
  })
}

export function useDeleteSegment() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ transcriptId, segmentStart }: { transcriptId: number; segmentStart: number }) =>
      api.deleteSegment(transcriptId, segmentStart),
    onSuccess: () => refreshTranscriptsAndSpeakers(queries),
  })
}

export function useHighlights(transcriptId: number | null) {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.highlights(transcriptId ?? -1),
    queryFn: () => api.listHighlights(transcriptId!),
    enabled: transcriptId !== null,
  })
}

// The highlights as the editor shows them, asked for only when not loaded yet.
export function useReadHighlights() {
  const api = useApi()
  const queries = useQueryClient()
  return useCallback((id: number) => queries.ensureQueryData({
    queryKey: queryKeys.highlights(id),
    queryFn: () => api.listHighlights(id),
  }), [api, queries])
}

type HighlightWords = { transcriptId: number; from: HighlightPoint; to: HighlightPoint }

// Each answers with the highlights as they are now, which replace the ones shown.
export function useAddHighlight() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ transcriptId, from, to }: HighlightWords) => api.addHighlight(transcriptId, from, to),
    onSuccess: ({ highlights }, { transcriptId }) => queries.setQueryData(queryKeys.highlights(transcriptId), highlights),
  })
}

export function useRemoveHighlightWords() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ transcriptId, from, to }: HighlightWords) => api.removeHighlightWords(transcriptId, from, to),
    onSuccess: (highlights, { transcriptId }) => queries.setQueryData(queryKeys.highlights(transcriptId), highlights),
  })
}

// The comment and the deletion show at once and go back if the request fails.
function useHighlightChange<T extends { transcriptId: number; highlightId: number }>(
  send: (change: T) => Promise<void>,
  apply: (highlights: Highlight[], change: T) => Highlight[],
) {
  const queries = useQueryClient()
  return useMutation({
    mutationFn: send,
    onMutate: async change => {
      const key = queryKeys.highlights(change.transcriptId)
      await queries.cancelQueries({ queryKey: key })
      const before = queries.getQueryData<Highlight[]>(key)
      if (before) queries.setQueryData(key, apply(before, change))
      return { before }
    },
    onError: (_error, change, context) => {
      if (context?.before) queries.setQueryData(queryKeys.highlights(change.transcriptId), context.before)
    },
    onSettled: (_data, _error, change) => queries.invalidateQueries({ queryKey: queryKeys.highlights(change.transcriptId) }),
  })
}

export function useHighlightComment() {
  const api = useApi()
  return useHighlightChange(
    ({ transcriptId, highlightId, comment }: { transcriptId: number; highlightId: number; comment: string | null }) =>
      api.setHighlightComment(transcriptId, highlightId, comment),
    (highlights, { highlightId, comment }) => highlights.map(highlight => (
      highlight.id === highlightId ? { ...highlight, comment: comment?.trim() ? comment : null } : highlight
    )),
  )
}

export function useDeleteHighlight() {
  const api = useApi()
  return useHighlightChange(
    ({ transcriptId, highlightId }: { transcriptId: number; highlightId: number }) => api.deleteHighlight(transcriptId, highlightId),
    (highlights, { highlightId }) => highlights.filter(highlight => highlight.id !== highlightId),
  )
}

export function useAssignSpeaker() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (assignment: SpeakerAssignment) => api.assignSpeaker(assignment),
    onSuccess: () => refreshTranscriptsAndSpeakers(queries),
  })
}

export function useUndoSpeakerAssignment() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (undo: SpeakerUndo) => api.undoSpeakerAssignment(undo),
    onSuccess: () => refreshTranscriptsAndSpeakers(queries),
  })
}

// A possible match confirmed, or its Undo: the review of the recording follows.
export function useConfirmPossibleMatch() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ transcriptId, speakerId, confirmed }: { transcriptId: number; speakerId: string; confirmed: boolean }) =>
      (confirmed ? api.confirmPossibleMatch(transcriptId, speakerId) : api.unconfirmPossibleMatch(transcriptId, speakerId)),
    onSuccess: (_, { transcriptId }) => queries.invalidateQueries({ queryKey: queryKeys.candidates(transcriptId) }),
  })
}

// The new speaker is in the list at once, so a card can open on them.
export function useCreateSpeaker() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (create: SpeakerCreate) => api.createSpeaker(create),
    onSuccess: async created => {
      queries.setQueryData<Speaker[]>(queryKeys.speakers, speakers => speakers && [...speakers, created])
      await queries.invalidateQueries({ queryKey: queryKeys.speakers })
    },
  })
}

export function useUpdateSpeaker() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ speakerId, update }: { speakerId: string; update: SpeakerUpdate }) => api.updateSpeaker(speakerId, update),
    // The answer shows at once: the refresh below may give way to one of
    // useAppEventsSync(), and the card drops its edits when this is done.
    onSuccess: saved => {
      queries.setQueryData<Speaker[]>(queryKeys.speakers, speakers => speakers?.map(speaker => (speaker.id === saved.id ? saved : speaker)))
      return refreshTranscriptsAndSpeakers(queries)
    },
  })
}

// A new photo, or none: every avatar of the speaker follows.
export function useSetSpeakerPhoto() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ speakerId, photo }: { speakerId: string; photo: Blob }) => api.setSpeakerPhoto(speakerId, photo),
    onSuccess: () => queries.invalidateQueries({ queryKey: queryKeys.speakers }),
  })
}

export function useRemoveSpeakerPhoto() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (speakerId: string) => api.removeSpeakerPhoto(speakerId),
    onSuccess: () => queries.invalidateQueries({ queryKey: queryKeys.speakers }),
  })
}

// The backend has rewritten the mentions of a speaker who is gone: the notes kept
// here and the ones open in an editor follow.
function rewriteNotes(queries: QueryClient, change: MentionChange) {
  queries.setQueriesData<Note>({ queryKey: queryKeys.notes }, note => (note?.content ? { ...note, content: rewriteMentions(note.content as JSONContent, change) as NoteDocument } : note))
  announceMentionChange(change)
}

// Their segments become Unassigned in every recording, so the recordings are asked
// for again; the speaker leaves the list at once and is not asked about again.
export function useDeleteSpeaker() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: async (speakerId: string) => {
      try {
        await api.deleteSpeaker(speakerId)
      } catch (error) {
        // Already gone is what was asked for.
        if (!(error instanceof ApiError && error.status === 404)) throw error
      }
    },
    onSuccess: (_result, speakerId) => {
      const name = queries.getQueryData<Speaker[]>(queryKeys.speakers)?.find(speaker => speaker.id === speakerId)?.name ?? null
      rewriteNotes(queries, { kind: 'delete', id: speakerId, name })
      queries.setQueryData<Speaker[]>(queryKeys.speakers, speakers => speakers?.filter(speaker => speaker.id !== speakerId))
      queries.removeQueries({ queryKey: [...queryKeys.speakers, speakerId] })
      void queries.invalidateQueries({ queryKey: queryKeys.speakers })
      void refreshTranscripts(queries)
    },
  })
}

export function useMergeSpeaker() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ speakerId, intoId }: { speakerId: string; intoId: string }) => api.mergeSpeaker(speakerId, intoId),
    onSuccess: ({ speaker }, { speakerId }) => {
      rewriteNotes(queries, { kind: 'merge', from: speakerId, into: speaker.id })
      queries.setQueryData<Speaker[]>(queryKeys.speakers, speakers => speakers
        ?.filter(s => s.id !== speakerId)
        .map(s => (s.id === speaker.id ? speaker : s)))
      queries.removeQueries({ queryKey: [...queryKeys.speakers, speakerId] })
      void queries.invalidateQueries({ queryKey: queryKeys.speakers })
      void refreshTranscripts(queries)
    },
  })
}

// Files that went into the queue before one failed stay there, so the caller can
// take them off its list and not send them twice.
export class AddToQueueError extends Error {
  readonly added: number
  readonly error: ApiError

  constructor(added: number, error: ApiError) {
    super(error.message)
    this.name = 'AddToQueueError'
    this.added = added
    this.error = error
  }
}

export type QueueFiles = {
  // A null title is the file name.
  files: readonly { audioPath: string; title: string | null }[]
  // Null is the backend's own: its default model, and the language detected from the audio.
  whisperModel: string | null
  // Off: no speakers, and no diarization model needed.
  diarize?: boolean
  language: string | null
}

// Puts files into the transcription queue one at a time, in the order given, all with
// one model and language. Stops at the first refusal.
export function useAddToQueue() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: async ({ files, whisperModel, language, diarize }: QueueFiles) => {
      for (const [added, { audioPath, title }] of files.entries()) {
        try {
          await api.addQueueJob({ audioPath, whisperModel, language, title, diarize })
        } catch (error) {
          throw new AddToQueueError(added, error instanceof ApiError ? error : new ApiError(0, String(error)))
        }
      }
    },
    onSettled: () => queries.invalidateQueries({ queryKey: queryKeys.queue }),
  })
}

// The job of a finished recording (to transcribe it again, or to identify its
// speakers), waiting, running or failed; null when it has none. Its text and speakers
// cannot be changed while the job waits or runs (jobHoldsRecording).
export function useTranscriptJob(transcriptId: number | null): QueueJob | null {
  const { data } = useQueue()
  if (transcriptId === null) return null
  return data?.jobs.find(job => job.transcript_id === transcriptId) ?? null
}

// One recording or several, as selected in the sidebar: several go in one request,
// all or none.
export function useTranscribeAgain() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: async ({ transcriptIds, ...job }: TranscribeAgain & { transcriptIds: number[] }) => (transcriptIds.length === 1
      ? [await api.transcribeAgain(transcriptIds[0], job)]
      : api.transcribeAgainMany(transcriptIds, job)),
    onSettled: () => queries.invalidateQueries({ queryKey: queryKeys.queue }),
  })
}

export function useIdentifySpeakers() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: async (transcriptIds: number[]) => (transcriptIds.length === 1
      ? [await api.identifySpeakers(transcriptIds[0])]
      : api.identifySpeakersMany(transcriptIds)),
    onSettled: () => queries.invalidateQueries({ queryKey: queryKeys.queue }),
  })
}

// The snapshot that follows on WS /ws/queue shows the change; asking again covers a
// connection that is down.
export function useUpdateQueueJob() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: ({ jobId, update }: { jobId: string; update: QueueJobUpdate }) => api.updateQueueJob(jobId, update),
    onSuccess: () => queries.invalidateQueries({ queryKey: queryKeys.queue }),
  })
}

// The backend keeps the start mode with the queue. The answer is the new snapshot,
// shown at once; the one that follows on WS /ws/queue says the same.
export function useSetQueueStartMode() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (startMode: QueueStartMode) => api.setQueueStartMode(startMode),
    onSuccess: snapshot => queries.setQueryData(queryKeys.queue, snapshot),
  })
}

export type QueueControl = 'start' | 'pause'

// Start, pause and a new order answer the queue after the change: it is shown at
// once, before the snapshot on WS /ws/queue.
export function useQueueControl() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (action: QueueControl) => (action === 'start' ? api.startQueue() : api.pauseQueue()),
    onSuccess: snapshot => queries.setQueryData(queryKeys.queue, snapshot),
  })
}

export function useReorderQueue() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (jobIds: readonly string[]) => api.reorderQueue(jobIds),
    onSuccess: snapshot => queries.setQueryData(queryKeys.queue, snapshot),
  })
}

export function useRetryQueueJob() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (jobId: string) => api.retryQueueJob(jobId),
    onSuccess: () => queries.invalidateQueries({ queryKey: queryKeys.queue }),
  })
}

export function useDeleteQueueJob() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (jobId: string) => api.deleteQueueJob(jobId),
    onSuccess: () => queries.invalidateQueries({ queryKey: queryKeys.queue }),
  })
}

// Several jobs in one request (POST /queue/jobs/delete); those already gone count as deleted.
export function useDeleteQueueJobs() {
  const api = useApi()
  const queries = useQueryClient()
  return useMutation({
    mutationFn: (jobIds: readonly string[]) => api.deleteQueueJobs(jobIds),
    onSuccess: () => queries.invalidateQueries({ queryKey: queryKeys.queue }),
  })
}

// What is asked for again when the backend is back. Not a note that has loaded: the cache
// has what was typed, which could not be saved while the backend was away.
const refreshedOnReturn = ({ queryKey: [kind], state }: Query) => (
  kind !== queryKeys.connected[0] && !(kind === queryKeys.notes[0] && state.data !== undefined)
)

// Keeps the cache up with what others change (WS /ws/events) while the calling component
// is mounted: the app's root calls it once. The window's own changes come back here too.
export function useAppEventsSync() {
  const api = useApi()
  const queries = useQueryClient()
  useEffect(() => {
    let heard = false
    return api.subscribeAppEvents(event => {
      // Back after a break: what changed meanwhile was not heard. The first time
      // everything has just been read.
      const back = event.type === 'connected' && heard
      if (event.type === 'connected') heard = true
      if (!back && event.type !== 'speaker_changed' && event.type !== 'transcript_renamed') return
      // The window's own rename, shown before the backend answered.
      if (event.type === 'transcript_renamed'
        && queries.getQueryData<TranscriptListItem[]>(queryKeys.transcripts)?.find(item => item.id === event.transcript_id)?.title === event.title) return
      // Both, for either: a speaker's card lists recordings by title, and
      // candidates, under the transcripts, name speakers.
      void refreshTranscriptsAndSpeakers(queries)
      void queries.invalidateQueries({ queryKey: ['search'] })
    })
  }, [api, queries])
}

// Keeps the cache up with WS /ws/queue while the calling component is mounted:
// the app's root calls it once. onEvent is for what a screen shows itself, such
// as the toast of a failed job.
export function useQueueEventsSync(onEvent?: (event: QueueUpdate) => void) {
  const api = useApi()
  const queries = useQueryClient()
  const latestOnEvent = useRef(onEvent)
  latestOnEvent.current = onEvent

  useEffect(() => api.subscribeQueueEvents(event => {
    if (event.type === 'snapshot') queries.setQueryData(queryKeys.queue, event)
    if (event.type === 'job_done') void refreshTranscriptsAndSpeakers(queries)
    if (event.type === 'text_fragments') {
      const key = 'job_id' in event.owner ? queryKeys.jobText(event.owner.job_id) : queryKeys.recordingText
      queries.setQueryData<TextFragment[]>(key, text => withTextEvent(text, event))
    }
    latestOnEvent.current?.(event)
  }, connected => {
    queries.setQueryData(queryKeys.connected, connected)
    // A job may have finished while no one was listening.
    if (connected) void queries.invalidateQueries({ predicate: refreshedOnReturn })
  }), [api, queries])
}
