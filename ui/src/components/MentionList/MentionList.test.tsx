import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, test } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { mentionList, type MentionCandidate } from './mention-list'
import { MentionList } from './MentionList'

const LONG = 'Maximiliane Alexandra von Hohenberg-Schwarzenfels'
const CANDIDATES: MentionCandidate[] = [
  { id: 'anna', name: 'Anna Petrova', handle: 'anna', color: 5, inRecording: true },
  { id: 'long', name: LONG, handle: 'maxi', color: 3, inRecording: true },
  { id: 'mark', name: 'Mark Ellis', handle: 'mark', color: 1, inRecording: false },
]

// The note's editor moves the highlight with the arrow keys and keeps the focus.
function Note() {
  const [active, setActive] = useState(0)
  const { sections, options } = mentionList(CANDIDATES, '')
  return (
    <>
      <div
        role="textbox"
        tabIndex={0}
        aria-label="Note"
        onKeyDown={event => {
          const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
          if (step) setActive(at => (at + step + options.length) % options.length)
        }}
      />
      <MentionList sections={sections} active={active} onHover={setActive} onSelect={() => {}} />
    </>
  )
}

function renderNote() {
  render(<OverlayProvider><Note /></OverlayProvider>)
  for (const candidate of CANDIDATES) {
    const name = screen.getByText(candidate.name)
    Object.defineProperty(name, 'scrollWidth', { configurable: true, value: candidate.name === LONG ? 300 : 80 })
    Object.defineProperty(name, 'clientWidth', { configurable: true, value: 120 })
  }
}

const key = (name: string) => fireEvent.keyDown(screen.getByRole('textbox', { name: 'Note' }), { key: name })
const tooltip = () => screen.queryByRole('tooltip')?.textContent ?? null

describe('a cut name the arrow keys reach in the list of @', () => {
  test('shows whole at once', () => {
    renderNote()
    key('ArrowDown')
    expect(tooltip()).toBe(LONG)
  })

  test('none for a name that fits', () => {
    renderNote()
    key('ArrowDown')
    key('ArrowDown')
    expect(tooltip()).toBeNull()
  })

  test('none on the option the list opens with', () => {
    renderNote()
    expect(tooltip()).toBeNull()
  })

  test('none on an option the pointer highlights, until it waits', () => {
    renderNote()
    fireEvent.mouseEnter(screen.getAllByRole('option')[1])
    expect(tooltip()).toBeNull()
  })
})
