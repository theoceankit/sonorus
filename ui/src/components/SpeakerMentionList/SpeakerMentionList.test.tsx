import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, test } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import type { FilterSpeaker } from '../SpeakerFilterMenu/SpeakerFilterMenu'
import { SpeakerMentionList } from './SpeakerMentionList'

const LONG = 'Maximiliane Alexandra von Hohenberg-Schwarzenfels'
const LONG_HANDLE = 'mark.ellis.of.the.sales.department'
const SPEAKERS: FilterSpeaker[] = [
  { id: 'anna', name: 'Anna Petrova', handle: 'anna', color: 5 },
  { id: 'long', name: LONG, handle: 'maximiliane.alexandra.hohenberg', color: 3 },
  { id: 'mark', name: 'Mark Ellis', handle: LONG_HANDLE, color: 1 },
  { id: 'lena', name: 'Lena Kovacs', handle: 'lena', color: 4 },
]

// The search field keeps the focus and moves the highlight with the arrow keys.
function Search() {
  const [activeId, setActiveId] = useState('anna')
  return (
    <>
      <input
        aria-label="Search"
        onKeyDown={event => {
          const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
          const at = SPEAKERS.findIndex(speaker => speaker.id === activeId) + step
          if (step) setActiveId(SPEAKERS[Math.max(0, Math.min(SPEAKERS.length - 1, at))].id)
        }}
      />
      <SpeakerMentionList id="mentions" speakers={SPEAKERS} activeId={activeId} onActive={speaker => setActiveId(speaker.id)} onSelect={() => {}} />
    </>
  )
}

function widths(text: string, cut: boolean) {
  const element = screen.getByText(text)
  Object.defineProperty(element, 'scrollWidth', { configurable: true, value: cut ? 300 : 40 })
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: 120 })
}

function renderSearch() {
  render(<OverlayProvider><Search /></OverlayProvider>)
  for (const speaker of SPEAKERS) {
    widths(speaker.name, speaker.name === LONG)
    widths(`@${speaker.handle}`, speaker.handle.length > 20)
  }
}

const key = (name: string) => fireEvent.keyDown(screen.getByRole('textbox'), { key: name })
const tooltips = () => screen.queryAllByRole('tooltip').map(tooltip => tooltip.textContent)

describe('a cut name the arrow keys reach in the speakers of @ in the search', () => {
  test('the name, cut with its handle, shows alone', () => {
    renderSearch()
    key('ArrowDown')
    expect(tooltips()).toEqual([LONG])
  })

  test('the handle when only the handle is cut', () => {
    renderSearch()
    key('ArrowDown')
    key('ArrowDown')
    expect(tooltips()).toEqual([`@${LONG_HANDLE}`])
  })

  test('none when the name and the handle fit', () => {
    renderSearch()
    key('ArrowDown')
    key('ArrowDown')
    key('ArrowDown')
    expect(tooltips()).toEqual([])
  })

  test('none on the speaker the list opens with', () => {
    renderSearch()
    widths('Anna Petrova', true)
    expect(tooltips()).toEqual([])
  })

  test('none on a speaker the pointer highlights, until it waits', () => {
    renderSearch()
    fireEvent.pointerMove(screen.getAllByRole('option')[1], { clientX: 4, clientY: 4 })
    expect(tooltips()).toEqual([])
  })
})
