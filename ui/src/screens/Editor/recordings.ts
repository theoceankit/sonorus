import type { Folder, QueueJob, Speaker, TranscriptListItem } from '../../api/types'
import { inFolder } from '../../api/folders'
import type { StackSpeaker } from '../../components/AvatarStack/AvatarStack'
import type { Weekday } from '../../components/Calendar/calendar-days'
import { speakerColor } from '../../styles/speaker-colors'

export interface RecordingSection {
  title: string
  items: TranscriptListItem[]
  // Folders, in place of items: each with the recordings listed in it.
  folders?: { folder: Folder; items: TranscriptListItem[] }[]
}

// created_at is local time, with a UTC offset for a live recording's start and none
// otherwise: either way its first ten characters are the local date.
const dayOf = (createdAt: string, now: Date) => (createdAt ? new Date(`${createdAt.slice(0, 10)}T00:00:00`) : startOfDay(now))
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())

// Local midnight of the first day of the week that holds now. It steps back by dates,
// not by hours, so a change of clocks in between moves nothing.
export function startOfWeek(now: Date, firstDay: Weekday): Date {
  const start = startOfDay(now)
  start.setDate(start.getDate() - ((start.getDay() - firstDay + 7) % 7))
  return start
}

// The section of a recording that is neither pinned nor in a folder.
export const dateSectionOf = (item: TranscriptListItem, now: Date, firstDay: Weekday) => (dayOf(item.created_at, now) >= startOfWeek(now, firstDay) ? 'This week' : 'Earlier')

export interface GroupOptions {
  // The first day of the week, 0 for Sunday as Date.getDay() counts.
  firstDay: Weekday
  // The pinned recordings, in their order.
  pinnedIds?: readonly number[]
  // The folders, in the order to show them.
  folders?: readonly Folder[]
}

// The sections of the sidebar, worked out here: the API has its own (Today, Yesterday,
// Last week or a date). In order, each left out when empty:
// - Pinned: the pinned recordings, in the order given;
// - Folders: every folder, empty ones too, with its recordings that are not pinned,
//   in the order of the folder (inFolder());
// - This week: the others made since local midnight of the first day of the current
//   calendar week, a recording without a date counted as today;
// - Earlier: all the rest.
// A recording in a folder that is not among them is listed as one in none.
export function groupRecordings(items: TranscriptListItem[], now: Date, { firstDay, pinnedIds = [], folders = [] }: GroupOptions): RecordingSection[] {
  const pinned = pinnedIds.flatMap(id => items.filter(item => item.id === id))
  const known = new Set(folders.map(folder => folder.id))
  const unpinned = items.filter(item => !pinnedIds.includes(item.id))
  const rest = unpinned.filter(item => item.folder_id == null || !known.has(item.folder_id))
  const sections: RecordingSection[] = [
    { title: 'Pinned', items: pinned },
    { title: 'Folders', items: [], folders: folders.map(folder => ({ folder, items: inFolder(unpinned, folder.id) })) },
    { title: 'This week', items: rest.filter(item => dateSectionOf(item, now, firstDay) === 'This week') },
    { title: 'Earlier', items: rest.filter(item => dateSectionOf(item, now, firstDay) === 'Earlier') },
  ]
  return sections.filter(section => section.items.length > 0 || !!section.folders?.length)
}

// A row of the sidebar's list: a recording, or a job of the queue.
export type ListRow = { kind: 'recording'; item: TranscriptListItem } | { kind: 'job'; job: QueueJob }

export interface ListSection {
  title: string
  rows: ListRow[]
  // Folders, in place of rows.
  folders?: { folder: Folder; rows: ListRow[] }[]
}

// The rows of a section to be seen: of its folders, those of the unfolded ones.
export const shownRows = (section: ListSection, expanded: readonly number[]): ListRow[] =>
  [...section.rows, ...(section.folders ?? []).flatMap(({ folder, rows }) => (expanded.includes(folder.id) ? rows : []))]

// The jobs of the queue among the sections of groupRecordings(), in the order of the
// queue. A job over a finished recording takes the recording's place, in whichever
// section or folder it is. The others, new files (and a job whose recording is not in the list),
// stand at the top of This week, which comes after Pinned and Folders for them alone if it has no
// recordings: a new file's recording is made now, so it stays where its job was.
export function placeJobs(sections: readonly RecordingSection[], jobs: readonly QueueJob[]): ListSection[] {
  const listed = new Set(sections.flatMap(section => [section, ...(section.folders ?? [])].flatMap(({ items }) => items.map(item => item.id))))
  const jobOf = new Map(jobs.flatMap(job => (job.transcript_id !== null && listed.has(job.transcript_id) ? [[job.transcript_id, job] as const] : [])))
  const fresh: ListRow[] = jobs.filter(job => job.transcript_id === null || !listed.has(job.transcript_id)).map(job => ({ kind: 'job', job }))
  const rowOf = (item: TranscriptListItem): ListRow => {
    const job = jobOf.get(item.id)
    return job ? { kind: 'job', job } : { kind: 'recording', item }
  }
  const result: ListSection[] = sections.map(({ title, items, folders }) => ({
    title,
    rows: items.map(rowOf),
    ...(folders ? { folders: folders.map(({ folder, items: inside }) => ({ folder, rows: inside.map(rowOf) })) } : {}),
  }))
  if (fresh.length === 0) return result
  const week = result.find(section => section.title === 'This week')
  if (week) week.rows.unshift(...fresh)
  else result.splice(result.filter(section => section.title === 'Pinned' || section.title === 'Folders').length, 0, { title: 'This week', rows: fresh })
  return result
}

export function stackSpeakers(speakerIds: string[], speakers: Speaker[]): StackSpeaker[] {
  return speakerIds.map(id => {
    const found = speakers.find(speaker => speaker.id === id)
    return found?.name
      ? { id, name: found.name, color: speakerColor(found.color_index), photo: found.photo_url, title: found.name }
      : { id, kind: 'unknown' }
  })
}

// The notes go with the recording, so a recording that has them says so.
export const deleteRecordingPrompt = (title: string, hasNote = false) => ({
  title: title ? `Delete "${title}"?` : 'Delete this transcript?',
  body: `The transcript${hasNote ? ', its notes' : ''} and its recording made in Sonorus will be deleted. Imported audio files are kept.`,
  warning: 'This cannot be undone.',
})

// Several recordings at once: how many, and the notes if any of them has some.
export const deleteRecordingsPrompt = (count: number, anyNote = false) => ({
  title: `Delete ${count} recordings?`,
  body: `The transcripts${anyNote ? ', their notes' : ''} and their recordings made in Sonorus will be deleted. Imported audio files are kept.`,
  warning: 'This cannot be undone.',
})

// Whether the open recording was deleted, by Delete all data or in another window:
// on the list before and not now. One the list has not had yet, such as a recording
// opened from the toast of a finished job before the list was read again, is not.
export function goneFromList(openId: number | null, before: readonly number[] | null, now: readonly number[]): boolean {
  return openId !== null && !!before?.includes(openId) && !now.includes(openId)
}

// The recordings in the list before and not now; none before the list first loads.
export function leftList(before: readonly number[] | null, now: readonly number[]): number[] {
  return before ? before.filter(id => !now.includes(id)) : []
}

// Two recordings to merge, earlier first: by their date as the backend orders them
// (created_at, compared as written), then by id.
export function mergeOrder<T extends Pick<TranscriptListItem, 'id' | 'created_at'>>(a: T, b: T): [T, T] {
  const earlierFirst = a.created_at < b.created_at || (a.created_at === b.created_at && a.id < b.id)
  return earlierFirst ? [a, b] : [b, a]
}

// Why the recordings cannot be merged, as the backend would say it; null when they can.
// Two are needed, both with speakers or both without.
export function mergeRefusal(items: readonly Pick<TranscriptListItem, 'id' | 'title' | 'diarized'>[]): string | null {
  if (items.length !== 2 || items[0].id === items[1].id) return 'Select two recordings to merge.'
  const plain = items.find(item => !item.diarized)
  if (plain && items.some(item => item.diarized)) return `Identify speakers in "${plain.title}" first.`
  return null
}

export const mergeRecordingsPrompt = (earlier: string, later: string) => ({
  title: 'Merge 2 recordings?',
  body: `"${earlier}" and "${later}" become one recording, in the order they were made.`,
  warning: 'This cannot be undone.',
})
