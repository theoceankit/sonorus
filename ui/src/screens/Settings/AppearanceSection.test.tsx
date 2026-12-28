import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ApiProvider } from '../../api/ApiProvider'
import { createFixtureClient } from '../../api/fixtures/fixture-client'
import { App } from '../../App'
import { dismissAllToasts } from '../../components/Toast/toast-store'
import { OverlayProvider } from '../../OverlayProvider'
import type { ElectronAPI } from '../../platform/electron-api'
import { createMockElectronAPI } from '../../platform/electron-api-mock'
import { DEFAULT_SETTINGS } from '../../platform/settings'
import { findDialog, findTitlebarButton } from '../../test-queries'

vi.mock('../Editor/EditorScreen', () => import('../../test-editor'))

afterEach(() => {
  dismissAllToasts()
  vi.unstubAllGlobals()
})

async function setup({ saved = {}, api = {}, recording = false }: { saved?: object; api?: Partial<ElectronAPI>; recording?: boolean } = {}) {
  const bridge = createMockElectronAPI(api)
  await bridge.writeSettings({ ...DEFAULT_SETTINGS, ...saved })
  vi.stubGlobal('electronAPI', bridge)
  const client = createFixtureClient()
  if (recording) await client.startRecording({ title: 'Standup', mic: true, system: false })
  render(<ApiProvider client={client}><OverlayProvider><App /></OverlayProvider></ApiProvider>)
  await screen.findByRole('region', { name: 'This week' })
  await userEvent.click(await findTitlebarButton('Settings'))
  const dialog = await findDialog('Settings')
  await userEvent.click(within(dialog).getByRole('tab', { name: 'Appearance' }))
  return { bridge, client, dialog }
}

test('Dates stands after Interface', async () => {
  const { dialog } = await setup()
  await within(dialog).findByRole('slider', { name: 'Interface scale' })
  expect(within(dialog).getAllByRole('heading', { level: 3 }).map(title => title.textContent)).toEqual(['Interface', 'Dates'])
  expect(within(within(dialog).getByRole('region', { name: 'Dates' })).getByRole('combobox', { name: 'First day of week' })).toBeTruthy()
})

describe('title bar', () => {
  const field = (dialog: HTMLElement) => within(dialog).findByRole('combobox', { name: 'Title bar' })
  const choose = async (dialog: HTMLElement, name: string) => {
    await userEvent.click(await field(dialog))
    await userEvent.click(await screen.findByRole('option', { name }))
  }
  const restart = (dialog: HTMLElement) => within(dialog).queryByRole('button', { name: 'Restart' }) as HTMLButtonElement | null

  test('is Compact at first, after Theme, with nothing to restart for', async () => {
    const { dialog } = await setup()
    expect((await field(dialog)).textContent).toContain('Compact')
    const named = (name: string) => within(dialog).getByRole('combobox', { name })
    expect(within(dialog).getAllByRole('combobox').slice(0, 2)).toEqual([named('Theme'), named('Title bar')])
    expect(restart(dialog)).toBeNull()
  })

  test('another one is saved at once and asks for a restart until it is put back', async () => {
    const { bridge, dialog } = await setup()
    await choose(dialog, 'System')
    await waitFor(async () => expect((await bridge.readSettings()).titleBar).toBe('system'))
    expect(await within(dialog).findByText('Restart Sonorus to change the title bar.')).toBeTruthy()
    expect(restart(dialog)!.disabled).toBe(false)
    await choose(dialog, 'Compact')
    await waitFor(() => expect(restart(dialog)).toBeNull())
  })

  test('Restart starts the app again with the choice in the file', async () => {
    const seen: string[] = []
    const { bridge, dialog } = await setup({ api: { relaunchApp: async () => { seen.push((await bridge.readSettings()).titleBar); return 'restarting' } } })
    await choose(dialog, 'System')
    await waitFor(() => expect(restart(dialog)).toBeTruthy())
    await userEvent.click(restart(dialog)!)
    await waitFor(() => expect(seen).toEqual(['system']))
    expect(restart(dialog)!.disabled).toBe(true)
  })

  test('a restart the user called off can be asked for again', async () => {
    const relaunchApp = vi.fn(async () => 'cancelled' as const)
    const { dialog } = await setup({ saved: { titleBar: 'system' }, api: { relaunchApp } })
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Restart' }))
    await waitFor(() => expect(relaunchApp).toHaveBeenCalledOnce())
    await waitFor(() => expect(restart(dialog)!.disabled).toBe(false))
  })

  test('a restart that failed says why', async () => {
    const { dialog } = await setup({ saved: { titleBar: 'system' }, api: { relaunchApp: () => Promise.reject(new Error('no answer')) } })
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Restart' }))
    expect(await screen.findByText('Could not restart: no answer')).toBeTruthy()
    expect(restart(dialog)!.disabled).toBe(false)
  })

  test('while recording Restart is off and says why', async () => {
    const { dialog } = await setup({ saved: { titleBar: 'system' }, recording: true })
    expect(await within(dialog).findByText(/Stop the recording to restart\./)).toBeTruthy()
    expect(restart(dialog)!.disabled).toBe(true)
  })

  test('is not there on macOS, whatever was saved', async () => {
    const { dialog } = await setup({ saved: { titleBar: 'system' }, api: { getTitleBar: async () => null } })
    await within(dialog).findByRole('slider', { name: 'Interface scale' })
    expect(within(dialog).queryByRole('combobox', { name: 'Title bar' })).toBeNull()
    expect(restart(dialog)).toBeNull()
  })

  test('an unknown value reads as Compact', async () => {
    const { dialog } = await setup({ saved: { titleBar: 'fancy' } })
    expect((await field(dialog)).textContent).toContain('Compact')
    expect(restart(dialog)).toBeNull()
  })
})
