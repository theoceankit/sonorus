import { act, renderHook, waitFor } from '@testing-library/react'
import { useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { expect, test, vi } from 'vitest'
import { ApiProvider } from '../../api/ApiProvider'
import { QUEUE_JOB, queueSnapshot } from '../../api/fixtures/data'
import { createFixtureClient } from '../../api/fixtures/fixture-client'
import { queryKeys, useQueue, useTranscripts } from '../../api/queries'
import type { AppEvent } from '../../api/types'
import { useNotesSaver } from './useNotesSaver'

// The fixture client, with app events a test sends itself.
function setup() {
  const client = createFixtureClient()
  const listeners = new Set<(event: AppEvent) => void>()
  client.subscribeAppEvents = listener => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  const send = (event: AppEvent) => listeners.forEach(listener => listener(event))
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider client={client}>{children}</ApiProvider>
  const view = renderHook(() => ({ saver: useNotesSaver(null), queue: useQueue(), list: useTranscripts(), queries: useQueryClient() }), { wrapper })
  return { client, send, ...view }
}

const WRITER = { kind: 'mcp' as const, name: 'An agent' }

test('a note written to a job marks the job, and its cache is read again', async () => {
  const { send, result } = setup()
  await waitFor(() => expect(result.current.queue.data).toBeDefined())
  act(() => { result.current.queries.setQueryData(queryKeys.queue, queueSnapshot({ jobs: [{ ...QUEUE_JOB, id: 'q' }] })) })
  result.current.queries.setQueryData(queryKeys.note('q'), { content: null, version: null, updated_at: null, writer: null })
  send({ type: 'note_changed', transcript_id: null, job_id: 'q', version: 3, writer: WRITER })
  await waitFor(() => expect(result.current.queue.data?.jobs[0].has_note).toBe(true))
  expect(result.current.queries.getQueryData(queryKeys.note('q'))).toBeUndefined()
})

test('a recording the list does not have yet, kept for its note, brings the list again', async () => {
  const { client, send, result } = setup()
  await waitFor(() => expect(result.current.list.data).toBeDefined())
  const list = vi.spyOn(client, 'listTranscripts')
  send({ type: 'note_changed', transcript_id: 999, job_id: 'lost', version: 4, writer: WRITER })
  await waitFor(() => expect(list).toHaveBeenCalled())
})
