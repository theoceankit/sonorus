import { act, render, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ApiProvider } from '../../api/ApiProvider'
import { SPEAKER_IDS } from '../../api/fixtures/data'
import { createFixtureClient } from '../../api/fixtures/fixture-client'
import { App } from '../../App'
import { dismissAllToasts } from '../../components/Toast/toast-store'
import { OverlayProvider } from '../../OverlayProvider'
import { createMockElectronAPI } from '../../platform/electron-api-mock'
import { findDialog, findTitlebarButton } from '../../test-queries'

vi.mock('../Editor/EditorScreen', () => import('../../test-editor'))

// A speaker's card open while an agent changes the speaker.

afterEach(() => {
  dismissAllToasts()
  vi.unstubAllGlobals()
})

async function openAnna() {
  const client = createFixtureClient()
  vi.stubGlobal('electronAPI', createMockElectronAPI())
  render(<ApiProvider client={client}><OverlayProvider><App /></OverlayProvider></ApiProvider>)
  await userEvent.click(await findTitlebarButton('Speakers'))
  const dialog = within(await findDialog('Speakers'))
  await userEvent.click((await dialog.findAllByText('Anna Petrova'))[0].closest('button')!)
  const field = (label: string) => dialog.getByLabelText<HTMLInputElement>(label, { selector: 'input' })
  await dialog.findByLabelText('Name', { selector: 'input' })
  return { client, dialog, field, save: () => dialog.getByText('Save').closest('button')! }
}

test('a card with no edits follows the agent and has nothing to save', async () => {
  const { client, field, save } = await openAnna()
  act(() => client.changeSpeakerElsewhere(SPEAKER_IDS.anna, { name: 'Anna Kern', handle: 'anna.kern' }))
  await waitFor(() => expect(field('Name').value).toBe('Anna Kern'))
  expect(field('Handle').value).toBe('anna.kern')
  expect(save().disabled).toBe(true)
})

test('an edit of the emails is kept, and saving it keeps what the agent changed', async () => {
  const { client, dialog, field, save } = await openAnna()
  await userEvent.type(field('Email'), 'mine@example.com{Enter}')
  act(() => client.changeSpeakerElsewhere(SPEAKER_IDS.anna, { name: 'Anna Kern', emails: ['agent@example.com'] }))
  await waitFor(() => expect(field('Name').value).toBe('Anna Kern'))
  expect(dialog.getByText('mine@example.com')).toBeTruthy()
  const update = vi.spyOn(client, 'updateSpeaker')
  await userEvent.click(save())
  await waitFor(() => expect(save().disabled).toBe(true))
  expect(update).toHaveBeenCalledWith(SPEAKER_IDS.anna, { emails: ['agent@example.com', 'mine@example.com'] })
  expect(field('Name').value).toBe('Anna Kern')
})

test('a name being typed stays and wins', async () => {
  const { client, dialog, field, save } = await openAnna()
  await userEvent.type(field('Name'), ' Jr')
  act(() => client.changeSpeakerElsewhere(SPEAKER_IDS.anna, { name: 'Anna Kern', emails: ['agent@example.com'] }))
  await dialog.findByText('agent@example.com')
  expect(field('Name').value).toBe('Anna Petrova Jr')
  await userEvent.click(save())
  await waitFor(() => expect(save().disabled).toBe(true))
  const anna = (await client.listSpeakers()).find(({ id }) => id === SPEAKER_IDS.anna)!
  expect(anna).toMatchObject({ name: 'Anna Petrova Jr', emails: ['agent@example.com'] })
})
