import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, test, vi } from 'vitest'
import { ApiProvider } from './ApiProvider'
import { SPEAKER_IDS, WEEKLY_SYNC_ID } from './fixtures/data'
import { createFixtureClient } from './fixtures/fixture-client'
import { useAppEventsSync, useSpeakerCandidates, useSpeakers, useTranscripts } from './queries'

function renderSynced() {
  const client = createFixtureClient()
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider client={client}>{children}</ApiProvider>
  const hook = () => {
    useAppEventsSync()
    return { speakers: useSpeakers().data, transcripts: useTranscripts().data, candidates: useSpeakerCandidates(WEEKLY_SYNC_ID).data }
  }
  return { client, ...renderHook(hook, { wrapper }) }
}

const SOMEONE = Object.values(SPEAKER_IDS)[0]

test('a photo an agent set, and then removed, is shown', async () => {
  const { client, result } = renderSynced()
  const speaker = () => result.current.speakers?.find(({ id }) => id === SOMEONE)
  await waitFor(() => expect(speaker()).toBeDefined())
  act(() => client.changeSpeakerElsewhere(SOMEONE, { photo: 'a.jpg', photo_url: 'data:,a' }))
  await waitFor(() => expect(speaker()?.photo_url).toBe('data:,a'))
  act(() => client.changeSpeakerElsewhere(SOMEONE, { photo: null, photo_url: null }))
  await waitFor(() => expect(speaker()?.photo_url).toBeNull())
})

test('what names a speaker is read again with them', async () => {
  const { client, result } = renderSynced()
  await waitFor(() => expect(result.current.candidates).toBeDefined())
  const list = vi.spyOn(client, 'getSpeakerCandidates')
  act(() => client.changeSpeakerElsewhere(SOMEONE, { name: 'Renamed' }))
  await waitFor(() => expect(list).toHaveBeenCalledWith(WEEKLY_SYNC_ID))
})
