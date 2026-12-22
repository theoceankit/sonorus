import { describe, expect, test } from 'vitest'
import { TRANSCRIPTS, SPEAKERS, SPEAKER_IDS, FIXTURE_NOW, QUEUE_JOB, WEEKLY_SYNC_ID } from '../../api/fixtures/data'
import type { QueueJob, Speaker, TranscriptListItem } from '../../api/types'
import { deleteRecordingPrompt, deleteRecordingsPrompt, mergeOrder, mergeRecordingsPrompt, mergeRefusal, goneFromList, groupRecordings, leftList, placeJobs, shownRows, stackSpeakers, startOfWeek } from './recordings'

const item = (id: number, created_at: string, speakers: string[] = []): TranscriptListItem => ({
  id, created_at, speakers, title: `Recording ${id}`, status: 'done', opened: true, has_note: false, edited_segments: 0, diarized: true, has_speech: true, language: 'en', section: '', duration: '',
})
const titles = (sections: ReturnType<typeof groupRecordings>) =>
  sections.map(section => [section.title, section.items.map(i => i.id)])

// A Monday.
const NOW = new Date(2026, 9, 5, 12)
const MONDAY = 1
const SUNDAY = 0
const SATURDAY = 6
const week = (firstDay: 0 | 1 | 6, pinnedIds: number[] = []) => ({ firstDay, pinnedIds })

describe('the week starts on the first day of the week', () => {
  // A Tuesday.
  const tuesday = new Date(2026, 9, 6, 12)
  const items = [item(1, '2026-10-05T09:00:00'), item(2, '2026-10-04T18:00:00'), item(3, '2026-10-03T18:00:00')]

  test('from Monday, last Sunday is earlier', () => {
    expect(titles(groupRecordings(items, tuesday, week(MONDAY)))).toEqual([['This week', [1]], ['Earlier', [2, 3]]])
  })

  test('from Sunday, Sunday and Monday are this week', () => {
    expect(titles(groupRecordings(items, tuesday, week(SUNDAY)))).toEqual([['This week', [1, 2]], ['Earlier', [3]]])
  })

  test('from Saturday, the Saturday before is this week too', () => {
    expect(titles(groupRecordings(items, tuesday, week(SATURDAY)))).toEqual([['This week', [1, 2, 3]]])
  })
})

test('on the first day of the week only today is this week', () => {
  const items = [item(1, '2026-10-05T00:00:00'), item(2, '2026-10-04T23:59:00')]
  expect(titles(groupRecordings(items, NOW, week(MONDAY)))).toEqual([['This week', [1]], ['Earlier', [2]]])
})

test('on the last day of the week the whole week is this week', () => {
  const sunday = new Date(2026, 9, 11, 23, 30)
  const items = [item(1, '2026-10-11T23:00:00'), item(2, '2026-10-05T00:01:00'), item(3, '2026-10-04T23:59:00')]
  expect(titles(groupRecordings(items, sunday, week(MONDAY)))).toEqual([['This week', [1, 2]], ['Earlier', [3]]])
})

test('the week starts at midnight, whatever the time now', () => {
  const lateEvening = new Date(2026, 9, 7, 23, 30)
  const earlyMorning = new Date(2026, 9, 7, 0, 5)
  for (const now of [lateEvening, earlyMorning]) {
    expect(titles(groupRecordings([item(1, '2026-10-05T00:00:00')], now, week(MONDAY)))).toEqual([['This week', [1]]])
  }
})

test('a recording without a date counts as today, as on the backend', () => {
  expect(titles(groupRecordings([item(1, '')], NOW, week(MONDAY)))).toEqual([['This week', [1]]])
})

test('a recording of a live start, with its UTC offset, counts by its local date', () => {
  expect(titles(groupRecordings([item(1, '2026-10-05T00:10:00+02:00')], NOW, week(MONDAY)))).toEqual([['This week', [1]]])
})

test('empty sections are left out', () => {
  expect(groupRecordings([], NOW, week(MONDAY))).toEqual([])
  expect(titles(groupRecordings([item(1, '2026-01-01T10:00:00')], NOW, week(MONDAY)))).toEqual([['Earlier', [1]]])
})

test('pinned recordings come first, in the order given, and leave their sections', () => {
  const items = [item(1, '2026-10-05T10:00:00'), item(2, '2026-10-05T09:00:00'), item(3, '2026-01-01T10:00:00')]
  expect(titles(groupRecordings(items, NOW, week(MONDAY, [3, 1])))).toEqual([['Pinned', [3, 1]], ['This week', [2]]])
})

test('a pinned id that is not in the list is ignored', () => {
  expect(titles(groupRecordings([item(1, '2026-10-05T10:00:00')], NOW, week(MONDAY, [99])))).toEqual([['This week', [1]]])
})

test('nothing pinned by default', () => {
  expect(titles(groupRecordings([item(1, '2026-10-05T10:00:00')], NOW, { firstDay: MONDAY }))).toEqual([['This week', [1]]])
})

describe('folders', () => {
  const FOLDERS = [{ id: 7, name: 'Acme' }, { id: 8, name: 'Hiring' }]
  const inFolder = (id: number, folder_id: number | null, created_at = '2026-10-05T10:00:00') => ({ ...item(id, created_at), folder_id })
  const placed = (items: TranscriptListItem[], pinnedIds: number[] = [], jobs: QueueJob[] = []) =>
    placeJobs(groupRecordings(items, NOW, { firstDay: MONDAY, pinnedIds, folders: FOLDERS }), jobs)
  const shape = (sections: ReturnType<typeof placed>) => {
    const ids = (rows: (typeof sections)[number]['rows']) => rows.map(row => (row.kind === 'job' ? row.job.id : row.item.id))
    return sections.map(({ title, rows, folders }) => [title, folders ? folders.map(({ folder, rows: inside }) => [folder.name, ids(inside)]) : ids(rows)])
  }

  test('stand between Pinned and This week, empty ones too, with recordings listed nowhere else', () => {
    expect(shape(placed([inFolder(1, 7), inFolder(2, null), inFolder(3, 7, '2026-01-01T10:00:00'), inFolder(4, 7)], [4]))).toEqual([
      ['Pinned', [4]], ['Folders', [['Acme', [1, 3]], ['Hiring', []]]], ['This week', [2]],
    ])
  })

  test('recordings stand in a folder in the order given there, those not placed first', () => {
    const at = (id: number, folder_position: number | null) => ({ ...inFolder(id, 7), folder_position })
    expect(shape(placed([at(1, 1), at(2, null), at(3, 0)]))[0]).toEqual(['Folders', [['Acme', [2, 3, 1]], ['Hiring', []]]])
  })

  test('a recording of a folder not known is listed by its date', () => {
    expect(shape(placed([inFolder(1, 99)]))).toEqual([['Folders', [['Acme', []], ['Hiring', []]]], ['This week', [1]]])
  })

  test('a job takes the place of its recording in a folder; a new file stands in This week, after Folders', () => {
    const again = { ...QUEUE_JOB, id: 'again', transcript_id: 1 }
    const fresh = { ...QUEUE_JOB, id: 'fresh', transcript_id: null }
    expect(shape(placed([inFolder(1, 7), inFolder(2, 7)], [2], [again, fresh]))).toEqual([
      ['Pinned', [2]], ['Folders', [['Acme', ['again']], ['Hiring', []]]], ['This week', ['fresh']],
    ])
  })

  test('the rows of unfolded folders alone are seen', () => {
    const [folders] = placed([inFolder(1, 7), inFolder(2, 8)])
    expect(shownRows(folders, [])).toEqual([])
    expect(shownRows(folders, [8]).map(row => row.kind === 'recording' && row.item.id)).toEqual([2])
  })
})

describe('startOfWeek', () => {
  const day = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()]

  test('is local midnight of the first day of the current week', () => {
    const tuesday = new Date(2026, 9, 6, 15, 45)
    expect(day(startOfWeek(tuesday, MONDAY))).toEqual([2026, 10, 5, 0, 0])
    expect(day(startOfWeek(tuesday, SUNDAY))).toEqual([2026, 10, 4, 0, 0])
    expect(day(startOfWeek(tuesday, SATURDAY))).toEqual([2026, 10, 3, 0, 0])
  })

  test('is today on the first day of the week', () => {
    expect(day(startOfWeek(new Date(2026, 9, 4, 8), SUNDAY))).toEqual([2026, 10, 4, 0, 0])
  })

  test('goes back over the turn of a month and of a year', () => {
    expect(day(startOfWeek(new Date(2026, 9, 2, 8), MONDAY))).toEqual([2026, 9, 28, 0, 0])
    expect(day(startOfWeek(new Date(2027, 0, 1, 8), MONDAY))).toEqual([2026, 12, 28, 0, 0])
  })

  test('the day before the first day of the week is six days into it', () => {
    expect(day(startOfWeek(new Date(2026, 9, 4, 23, 59), MONDAY))).toEqual([2026, 9, 28, 0, 0])
  })
})

test('the fixtures, with Sunday first as in en-US', () => {
  const sections = groupRecordings(TRANSCRIPTS, FIXTURE_NOW, week(SUNDAY, [WEEKLY_SYNC_ID, 2]))
  expect(sections.map(s => [s.title, s.items.length])).toEqual([['Pinned', 2], ['This week', 1], ['Earlier', 13]])
})

const speaker = (id: string, name: string | null, color_index = 0) =>
  ({ id, name, color_index }) as Speaker

test('a named speaker gets the name and the colour', () => {
  expect(stackSpeakers(['a'], [speaker('a', 'Anna', 4)])).toEqual([{ id: 'a', name: 'Anna', color: 5, title: 'Anna' }])
})

test('a speaker with no name, or not in the list, is unknown', () => {
  expect(stackSpeakers(['a', 'b'], [speaker('a', null)])).toEqual([{ id: 'a', kind: 'unknown' }, { id: 'b', kind: 'unknown' }])
})

test('an empty name is no name', () => {
  expect(stackSpeakers(['a'], [speaker('a', '')])).toEqual([{ id: 'a', kind: 'unknown' }])
})

test('on the fixtures the colours follow the boards', () => {
  const [anna, mark, unknown] = stackSpeakers([SPEAKER_IDS.anna, SPEAKER_IDS.mark, SPEAKER_IDS.unknown1], SPEAKERS)
  expect(anna).toMatchObject({ name: 'Anna Petrova', color: 5 })
  expect(mark).toMatchObject({ name: 'Mark Ellis', color: 1 })
  expect(unknown).toMatchObject({ kind: 'unknown' })
})

test('delete prompt: names the recording and says it cannot be undone', () => {
  const prompt = deleteRecordingPrompt('Weekly sync')
  expect(prompt.title).toBe('Delete "Weekly sync"?')
  expect(prompt.body).not.toMatch(/cannot be undone/i)
  expect(prompt.warning).toBe('This cannot be undone.')
})

test('delete prompt: names the notes when the recording has them', () => {
  expect(deleteRecordingPrompt('Weekly sync').body).not.toMatch(/notes/)
  expect(deleteRecordingPrompt('Weekly sync', true).body).toBe('The transcript, its notes and its recording made in Sonorus will be deleted. Imported audio files are kept.')
})

test('delete prompt: falls back for an empty title', () => {
  expect(deleteRecordingPrompt('').title).toBe('Delete this transcript?')
})

describe('the prompt to delete several recordings', () => {
  test('counts them and says it cannot be undone', () => {
    const prompt = deleteRecordingsPrompt(3)
    expect(prompt.title).toBe('Delete 3 recordings?')
    expect(prompt.body).toBe('The transcripts and their recordings made in Sonorus will be deleted. Imported audio files are kept.')
    expect(prompt.warning).toBe('This cannot be undone.')
  })

  test('names the notes when any of them has some', () => {
    expect(deleteRecordingsPrompt(2, true).body).toBe('The transcripts, their notes and their recordings made in Sonorus will be deleted. Imported audio files are kept.')
  })
})

describe('goneFromList', () => {
  test('a recording that was on the list and is not any more is gone', () => {
    expect(goneFromList(5, [4, 5, 6], [4, 6])).toBe(true)
    expect(goneFromList(5, [5], [])).toBe(true)
  })

  test('a recording still on the list, or never on it yet, is not', () => {
    expect(goneFromList(5, [4, 5], [4, 5])).toBe(false)
    // Opened from the toast of a finished job before the list has it.
    expect(goneFromList(7, [4, 5], [4, 5])).toBe(false)
    expect(goneFromList(5, null, [4])).toBe(false)
    expect(goneFromList(null, [4, 5], [4])).toBe(false)
  })
})

describe('leftList', () => {
  test('the recordings on the list before and not now', () => {
    expect(leftList([4, 5, 6], [4, 6, 7])).toEqual([5])
    expect(leftList([4, 5], [4, 5])).toEqual([])
  })

  test('none before the list first loads', () => {
    expect(leftList(null, [4])).toEqual([])
  })
})

describe('jobs of the queue in the list', () => {
  const job = (id: string, transcript_id: number | null = null): QueueJob => ({ ...QUEUE_JOB, id, transcript_id, title: `Job ${id}` })
  const rows = (sections: ReturnType<typeof placeJobs>) =>
    sections.map(section => [section.title, section.rows.map(row => (row.kind === 'job' ? row.job.id : row.item.id))])
  const items = [item(1, '2026-10-05T09:00:00'), item(2, '2026-10-04T18:00:00'), item(3, '2026-09-20T18:00:00')]

  test('new files stand at the top of This week, in the order of the queue', () => {
    const sections = groupRecordings(items, NOW, week(MONDAY, [2]))
    expect(rows(placeJobs(sections, [job('b'), job('a')]))).toEqual([
      ['Pinned', [2]], ['This week', ['b', 'a', 1]], ['Earlier', [3]],
    ])
  })

  test('This week comes for the jobs alone, after Pinned and before Earlier', () => {
    const sections = groupRecordings([item(2, '2026-10-04T18:00:00'), item(3, '2026-09-20T18:00:00')], NOW, week(MONDAY, [2]))
    expect(rows(placeJobs(sections, [job('a')]))).toEqual([['Pinned', [2]], ['This week', ['a']], ['Earlier', [3]]])
    expect(rows(placeJobs([], [job('a')]))).toEqual([['This week', ['a']]])
  })

  test('a job over a finished recording takes its place, in whichever section it is', () => {
    const sections = groupRecordings(items, NOW, week(MONDAY, [2]))
    expect(rows(placeJobs(sections, [job('x', 3), job('y', 2), job('z', 1)]))).toEqual([
      ['Pinned', ['y']], ['This week', ['z']], ['Earlier', ['x']],
    ])
  })

  test('a job whose recording is not in the list stands with the new files', () => {
    const sections = groupRecordings(items, NOW, week(MONDAY))
    expect(rows(placeJobs(sections, [job('a'), job('x', 99)]))).toEqual([['This week', ['a', 'x', 1]], ['Earlier', [2, 3]]])
  })

  test('without jobs the sections stay as they are', () => {
    const sections = groupRecordings(items, NOW, week(MONDAY))
    expect(rows(placeJobs(sections, []))).toEqual([['This week', [1]], ['Earlier', [2, 3]]])
  })
})

describe('merging two recordings', () => {
  const item = (id: number, created_at: string, diarized = true, title = `Recording ${id}`) => ({ id, created_at, diarized, title })

  test('the earlier one comes first, whatever the order given, and by id on the same date', () => {
    const early = item(7, '2026-12-21T10:00:00+01:00')
    const late = item(3, '2026-12-21T10:40:00+01:00')
    expect(mergeOrder(late, early)).toEqual([early, late])
    expect(mergeOrder(early, late)).toEqual([early, late])
    const same = item(9, '2026-12-21T10:00:00+01:00')
    expect(mergeOrder(same, early)).toEqual([early, same])
  })

  test('two are needed, both with speakers or both without', () => {
    expect(mergeRefusal([item(1, 'a')])).toBe('Select two recordings to merge.')
    expect(mergeRefusal([item(1, 'a'), item(2, 'b'), item(3, 'c')])).toBe('Select two recordings to merge.')
    expect(mergeRefusal([item(1, 'a'), item(2, 'b', false, 'Notes only')])).toBe('Identify speakers in "Notes only" first.')
    expect(mergeRefusal([item(1, 'a'), item(2, 'b')])).toBeNull()
    expect(mergeRefusal([item(1, 'a', false), item(2, 'b', false)])).toBeNull()
  })

  test('the question names both, earlier first', () => {
    expect(mergeRecordingsPrompt('Planning call', 'Planning call 2')).toEqual({
      title: 'Merge 2 recordings?',
      body: '"Planning call" and "Planning call 2" become one recording, in the order they were made.',
      warning: 'This cannot be undone.',
    })
  })
})
