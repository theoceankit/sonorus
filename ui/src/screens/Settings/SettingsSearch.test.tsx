import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiProvider } from '../../api/ApiProvider'
import { createFixtureClient } from '../../api/fixtures/fixture-client'
import { dismissAllToasts } from '../../components/Toast/toast-store'
import { OverlayProvider } from '../../OverlayProvider'
import type { ElectronAPI } from '../../platform/electron-api'
import { createMockElectronAPI } from '../../platform/electron-api-mock'
import { DEFAULT_SETTINGS } from '../../platform/settings'
import { findDialog, queryDialog } from '../../test-queries'
import { SettingsProvider, useSettingsDialog } from './SettingsProvider'

// jsdom has no CSS Custom Highlight API: these stand in for it, so a test reads what is marked.
const marked = new Map<string, Set<Range>>()
beforeEach(() => {
  vi.stubGlobal('Highlight', class extends Set<Range> { constructor(...ranges: Range[]) { super(ranges) } })
  vi.stubGlobal('CSS', { ...globalThis.CSS, highlights: marked })
})
afterEach(() => {
  dismissAllToasts()
  marked.clear()
  vi.unstubAllGlobals()
})

const Open = () => {
  const { open } = useSettingsDialog()
  return <button onClick={() => open()}>Open</button>
}

async function setup(api: Partial<ElectronAPI> = {}) {
  const bridge = createMockElectronAPI(api)
  await bridge.writeSettings(DEFAULT_SETTINGS)
  vi.stubGlobal('electronAPI', bridge)
  render(<ApiProvider client={createFixtureClient()}><OverlayProvider><SettingsProvider><Open /></SettingsProvider></OverlayProvider></ApiProvider>)
  return { bridge, dialog: await openSettings() }
}
const openSettings = async () => {
  await userEvent.click(screen.getByText('Open'))
  return findDialog('Settings')
}
const field = (dialog: HTMLElement) => within(dialog).getByRole<HTMLInputElement>('searchbox', { name: 'Search settings' })
const search = (dialog: HTMLElement, query: string) => fireEvent.change(field(dialog), { target: { value: query } })
const tabs = (dialog: HTMLElement) => within(dialog).getAllByRole('tab')
const names = (dialog: HTMLElement) => tabs(dialog).map(tab => tab.getAttribute('aria-label') ?? tab.textContent)
const texts = () => [...(marked.get('settings-search') ?? [])].map(String)
const selected = (dialog: HTMLElement) => within(dialog).getByRole('tab', { selected: true }).textContent

test('typing marks each match of the open section and counts those of every section', async () => {
  const { dialog } = await setup()
  search(dialog, 'transcript')
  await waitFor(() => expect(names(dialog)).toContain('Models, 4 matches'))
  expect(selected(dialog)).toContain('General')
  expect(texts().length).toBeGreaterThan(2)
  expect(new Set(texts().map(text => text.toLowerCase()))).toEqual(new Set(['transcript']))
  expect(names(dialog)[0]).toBe(`General, ${texts().length} matches`)
})

test('the number at a section is what is marked in it once it is open', async () => {
  const { dialog } = await setup()
  search(dialog, 'ra')
  await waitFor(() => expect(names(dialog).some(name => name?.startsWith('Languages, '))).toBe(true))
  await waitFor(() => expect(names(dialog).some(name => name?.startsWith('GPU, '))).toBe(true))
  for (const tab of tabs(dialog)) {
    await userEvent.click(tab)
    expect(field(dialog).value).toBe('ra')
    const count = Number(/, (\d+) match/.exec(tab.getAttribute('aria-label') ?? '')?.[1] ?? 0)
    expect(texts(), tab.textContent!).toHaveLength(count)
  }
})

test('a section without matches is dimmed, in its place, and opens', async () => {
  const { dialog } = await setup()
  const before = names(dialog)
  search(dialog, 'first day')
  await waitFor(() => expect(names(dialog)).toContain('Appearance, 1 match'))
  expect(tabs(dialog).map(tab => tab.firstElementChild?.nextElementSibling?.textContent)).toEqual(before)
  const data = within(dialog).getByRole('tab', { name: 'Data' })
  expect(data.hasAttribute('data-dimmed')).toBe(true)
  expect(within(dialog).getByRole('tab', { name: /^Appearance/ }).hasAttribute('data-dimmed')).toBe(false)
  await userEvent.click(data)
  expect(within(dialog).getByRole('heading', { name: 'Data' })).toBeTruthy()
  expect(texts()).toEqual([])
})

test('Enter opens the first section with a match, scrolls to it and leaves the focus in the field', async () => {
  const scrolled: Element[] = []
  Element.prototype.scrollIntoView = function () { scrolled.push(this) }
  try {
    const { dialog } = await setup()
    await userEvent.click(field(dialog))
    await userEvent.keyboard('czech')
    await waitFor(() => expect(names(dialog)).toContain('Languages, 1 match'))
    expect(selected(dialog)).toBe('General')
    await userEvent.keyboard('{Enter}')
    expect(selected(dialog)).toContain('Languages')
    expect(scrolled.map(element => element.textContent)).toEqual(['Czech'])
    expect(document.activeElement).toBe(field(dialog))
  } finally {
    delete (Element.prototype as Partial<Element>).scrollIntoView
  }
})

test('the name of a section is found, the options of a closed list are not', async () => {
  const { dialog } = await setup()
  search(dialog, 'integrations')
  await waitFor(() => expect(names(dialog)).toContain('Integrations, 1 match'))
  search(dialog, 'saturday')
  expect(await within(dialog).findByText('No settings found')).toBeTruthy()
})

test('nothing found says so, and Enter stays where it is', async () => {
  const { dialog } = await setup()
  search(dialog, 'qwerty')
  expect((await within(dialog).findByText('No settings found')).closest('[role="status"]')).toBeTruthy()
  fireEvent.keyDown(field(dialog), { key: 'Enter' })
  expect(selected(dialog)).toBe('General')
})

test('the first Escape clears the field and all signs of the search, the second closes', async () => {
  const { dialog } = await setup()
  const before = names(dialog)
  await userEvent.click(field(dialog))
  await userEvent.keyboard('theme')
  await waitFor(() => expect(names(dialog)).toContain('Appearance, 1 match'))
  await userEvent.keyboard('{Escape}')
  expect(field(dialog).value).toBe('')
  expect(names(dialog)).toEqual(before)
  expect(dialog.querySelector('[data-dimmed]')).toBeNull()
  expect(texts()).toEqual([])
  // Only the open section is left on the page.
  expect(dialog.querySelectorAll('[role="tabpanel"]')).toHaveLength(1)
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(queryDialog('Settings')).toBeNull())
})

test('closing Settings forgets the search', async () => {
  const { dialog } = await setup()
  search(dialog, 'theme')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(queryDialog('Settings')).toBeNull())
  expect(texts()).toEqual([])
  expect(field(await openSettings()).value).toBe('')
})

test('the open section is not made again as a search starts', async () => {
  const { dialog } = await setup()
  const control = await within(dialog).findByRole('combobox', { name: 'Transcription language' })
  search(dialog, 'theme')
  await waitFor(() => expect(names(dialog)).toContain('Appearance, 1 match'))
  expect(control.isConnected).toBe(true)
})

test('a text that changes during a search is counted again', async () => {
  const { dialog } = await setup()
  await userEvent.click(within(dialog).getByRole('tab', { name: 'Integrations' }))
  search(dialog, 'connect claude code')
  expect(await within(dialog).findByText('No settings found')).toBeTruthy()
  const toggle = await within(dialog).findByRole<HTMLInputElement>('switch', { name: 'Let AI agents use Sonorus' })
  await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false))
  await userEvent.click(toggle)
  await waitFor(() => expect(names(dialog)).toContain('Integrations, 1 match'))
  expect(within(dialog).queryByText('No settings found')).toBeNull()
})

test('macOS has no GPU section to find anything in', async () => {
  const { dialog } = await setup({ getPlatform: async () => 'darwin' })
  await waitFor(() => expect(within(dialog).queryByRole('tab', { name: 'GPU' })).toBeNull())
  search(dialog, 'nvidia')
  expect(await within(dialog).findByText('No settings found')).toBeTruthy()
  await act(async () => {})
})
