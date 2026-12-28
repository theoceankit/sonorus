import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ApiProvider } from './api/ApiProvider'
import { GONE_AUDIO_IDS, QUEUE_JOB, queueSnapshot } from './api/fixtures/data'
import { createFixtureClient, type FixtureOptions } from './api/fixtures/fixture-client'
import { App } from './App'
import { dismissAllToasts } from './components/Toast/toast-store'
import { OverlayProvider } from './OverlayProvider'
import type { ElectronSettings } from './platform/electron-api'
import { createMockElectronAPI } from './platform/electron-api-mock'
import { DEFAULT_SETTINGS } from './platform/settings'
import { findDialog, findTitlebarButton, getButton, getTab, queryDialog } from './test-queries'

// The windows together with the Editor under them: what one changes in the other. What a
// window does alone is in its own tests, which run without the Editor (test-editor.tsx).

afterEach(() => {
  dismissAllToasts()
  vi.unstubAllGlobals()
})

async function setup(options: FixtureOptions = {}, saved: Partial<ElectronSettings> = {}) {
  const client = createFixtureClient(options)
  const bridge = createMockElectronAPI()
  await bridge.writeSettings({ ...DEFAULT_SETTINGS, ...saved })
  vi.stubGlobal('electronAPI', bridge)
  render(<ApiProvider client={client}><OverlayProvider><App /></OverlayProvider></ApiProvider>)
  return { client, bridge }
}

test('the empty screen opens Settings on Models', async () => {
  await setup({ scenario: 'empty' })
  const centre = await screen.findByRole('main', { name: 'Transcript' })
  await userEvent.click(await within(centre).findByRole('button', { name: 'Settings' }))
  expect(within(await findDialog('Settings')).getByRole('tab', { name: 'Models', selected: true })).toBeTruthy()
})

test('Delete all data asks first, deletes, says what went, and the library is empty', async () => {
  const { client } = await setup()
  await screen.findByLabelText('This week', { selector: 'section' })
  await client.setMcpEnabled(true)
  await client.setUseGpu(false)
  await userEvent.click(await findTitlebarButton('Settings'))
  const settings = await findDialog('Settings')
  await userEvent.click(getTab(settings, 'Data'))
  await userEvent.click(getButton('Delete', settings))
  const confirm = await screen.findByRole('alertdialog', { name: 'Delete all data?' })
  expect(confirm.textContent).toContain('This cannot be undone.')
  expect(confirm.textContent).toContain('the MCP server is turned off')
  await waitFor(() => expect(document.activeElement).toBe(within(confirm).getByRole('button', { name: 'Cancel' })))
  await userEvent.click(within(confirm).getByRole('button', { name: 'Delete everything' }))
  expect(await screen.findByText(/^Deleted \d+ transcripts?, \d+ speakers? and \d+ files?\.$/)).toBeTruthy()
  expect((await client.getMcp()).enabled).toBe(false)
  expect((await client.getGpuStatus()).use_gpu).toBe(true)
  await userEvent.click(getButton('Close', settings))
  await waitFor(() => expect(queryDialog('Settings')).toBeNull())
  expect(await within(screen.getByRole('main', { name: 'Transcript' })).findByText(/To make a new transcription, press/)).toBeTruthy()
})

describe('first day of the week', () => {
  const FIELD = 'First day of week'
  const region = (name: string) => screen.getByLabelText(name, { selector: 'section' })
  async function openAppearance(saved: Partial<ElectronSettings> = {}) {
    const { bridge } = await setup({}, saved)
    await screen.findByLabelText('This week', { selector: 'section' })
    await userEvent.click(await findTitlebarButton('Settings'))
    const dialog = await findDialog('Settings')
    await userEvent.click(getTab(dialog, 'Appearance'))
    return { bridge, dialog }
  }

  test('is automatic at first, by the locale, and the sidebar starts the week on it', async () => {
    const { dialog } = await openAppearance()
    // jsdom speaks en-US: the week starts on Sunday, so Sunday the 4th is this week.
    expect(within(dialog).getByRole('combobox', { name: FIELD }).textContent).toContain('Automatic (Sunday)')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(within(region('This week')).getByText('Weekly product sync')).toBeTruthy())
  })

  test('a chosen day is saved and the sidebar regroups at once', async () => {
    const { bridge, dialog } = await openAppearance()
    await userEvent.click(within(dialog).getByRole('combobox', { name: FIELD }))
    await userEvent.click(await screen.findByRole('option', { name: 'Monday' }))
    await waitFor(async () => expect((await bridge.readSettings()).firstDayOfWeek).toBe('monday'))
    await userEvent.keyboard('{Escape}')
    // Today is Monday the 5th: Sunday the 4th is last week now.
    await waitFor(() => expect(within(region('Earlier')).getByText('Weekly product sync')).toBeTruthy())
    expect(within(region('This week')).queryByText('Weekly product sync')).toBeNull()
  })

  test('Saturday takes in the Saturday before', async () => {
    const { dialog } = await openAppearance({ firstDayOfWeek: 'saturday' })
    expect(within(dialog).getByRole('combobox', { name: FIELD }).textContent).toContain('Saturday')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(within(region('This week')).getByText('Call with Mark')).toBeTruthy())
  })
})

test('Appears in of a speaker opens a recording in the Editor, and a recording without its file cannot play', async () => {
  await setup()
  await userEvent.click(await findTitlebarButton('Speakers'))
  const dialog = await findDialog('Speakers')
  await userEvent.click((await within(dialog).findAllByText(/Oliver Grant/))[0].closest('button')!)
  await within(dialog).findByText('Archived partner call')
  expect(GONE_AUDIO_IDS).toContain(7)
  expect((within(dialog).getByRole('button', { name: 'Audio unavailable' }) as HTMLButtonElement).disabled).toBe(true)
  await userEvent.click(within(dialog).getByText('Design review'))
  await waitFor(() => expect(queryDialog('Speakers')).toBeNull())
  expect(await screen.findByRole('heading', { name: 'Design review' })).toBeTruthy()
})

test('a failure on a missing alignment model waits for the window that is open to close', async () => {
  const { client } = await setup()
  await userEvent.click(await findTitlebarButton('New recording'))
  await findDialog('New recording')
  const error = 'Alignment model for language "cs" is not installed. Download it in Settings.'
  const job = { ...QUEUE_JOB, id: 'a', title: 'Call a', language: 'cs', status: 'failed' as const, error, error_code: 'alignment_model_missing', error_language: 'cs' }
  await act(async () => {
    client.playEvents({ steps: [
      { afterMs: 0, event: queueSnapshot({ jobs: [job] }) },
      { afterMs: 0, event: { type: 'job_failed', job_id: 'a', title: job.title, error, error_code: job.error_code, error_language: 'cs' } },
    ] })
    await new Promise(resolve => setTimeout(resolve, 20))
  })
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(screen.queryByRole('dialog', { name: /alignment/i })).toBeNull()
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')?.textContent).toContain('Czech'))
})
