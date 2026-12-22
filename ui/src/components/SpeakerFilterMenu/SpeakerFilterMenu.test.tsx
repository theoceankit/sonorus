import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { SpeakerFilterMenu, type FilterSpeaker } from './SpeakerFilterMenu'

const LONG = 'Maximiliane Alexandra von Hohenberg-Schwarzenfels'
const LONG_HANDLE = 'mark.ellis.of.the.sales.department'
const SPEAKERS: FilterSpeaker[] = [
  { id: 'anna', name: 'Anna Petrova', handle: 'anna', color: 5 },
  { id: 'long', name: LONG, handle: 'maximiliane.alexandra.hohenberg', color: 3 },
  { id: 'mark', name: 'Mark Ellis', handle: LONG_HANDLE, color: 1 },
  { id: 'lena', name: 'Lena Kovacs', handle: 'lena', color: 4 },
]

function widths(text: string, cut: boolean) {
  const element = screen.getByText(text)
  Object.defineProperty(element, 'scrollWidth', { configurable: true, value: cut ? 300 : 40 })
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: 120 })
}

function renderMenu() {
  render(<OverlayProvider><SpeakerFilterMenu speakers={SPEAKERS} onSelect={() => {}} /></OverlayProvider>)
  for (const speaker of SPEAKERS) {
    widths(speaker.name, speaker.name === LONG)
    widths(`@${speaker.handle}`, speaker.handle.length > 20)
  }
}

const tooltips = () => screen.queryAllByRole('tooltip').map(tooltip => tooltip.textContent)

describe('a cut name the arrow keys reach in the Speaker filter', () => {
  test('the name, cut with its handle, shows alone and at once', async () => {
    renderMenu()
    await userEvent.keyboard('{ArrowDown}')
    expect(tooltips()).toEqual([LONG])
  })

  test('the handle when only the handle is cut', async () => {
    renderMenu()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(tooltips()).toEqual([`@${LONG_HANDLE}`])
  })

  test('none when the name and the handle fit', async () => {
    renderMenu()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(tooltips()).toEqual([])
  })

  test('none on the speaker the menu opens with', () => {
    renderMenu()
    widths('Anna Petrova', true)
    expect(tooltips()).toEqual([])
  })

  test('goes as a search is typed', async () => {
    renderMenu()
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('m')
    expect(tooltips()).toEqual([])
  })

  test('none on a speaker the pointer highlights, until it waits', () => {
    renderMenu()
    fireEvent.pointerMove(screen.getAllByRole('option')[1], { clientX: 4, clientY: 4 })
    expect(tooltips()).toEqual([])
  })
})
