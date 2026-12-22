import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { useArrowRowTooltip } from './arrow-row'
import { Tooltip } from './Tooltip'

// jsdom has no layout: the width of the text and of its place are given.
function widths(element: HTMLElement, text: number, place: number) {
  Object.defineProperty(element, 'scrollWidth', { configurable: true, value: text })
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: place })
}

const ROWS = [
  { name: 'Anna Petrova', handle: 'anna' },
  { name: 'Maximiliane Alexandra von Hohenberg', handle: 'maxi' },
  { name: 'Mark Ellis', handle: 'mark.ellis.of.the.sales.department' },
  { name: 'Bartholomew Montgomery-Smythe', handle: 'bartholomew.montgomery.smythe' },
]

// A list whose focus stays elsewhere, as the field of a search: the arrow keys move
// its highlight, and so does the pointer.
function List() {
  const [active, setActive] = useState(0)
  const arrowRow = useArrowRowTooltip(active)
  return (
    <div
      onKeyDown={event => {
        if (event.key === 'ArrowDown') setActive(at => Math.min(ROWS.length - 1, at + 1))
        if (event.key === 'ArrowUp') setActive(at => Math.max(0, at - 1))
      }}
    >
      <input aria-label="Field" autoFocus />
      <div role="listbox">
        {ROWS.map((row, index) => (
          <div key={row.name} role="option" aria-selected={index === active} onPointerMove={() => setActive(index)}>
            <Tooltip text={row.name} whenCut {...arrowRow.slot(index === active, 0)}><span style={{ textOverflow: 'ellipsis' }}>{row.name}</span></Tooltip>
            <Tooltip text={`@${row.handle}`} whenCut {...arrowRow.slot(index === active, 1)}><span style={{ textOverflow: 'ellipsis' }}>@{row.handle}</span></Tooltip>
          </div>
        ))}
      </div>
    </div>
  )
}

function renderList() {
  render(<OverlayProvider><List /></OverlayProvider>)
  for (const row of ROWS) {
    widths(screen.getByText(row.name), row.name.length > 20 ? 300 : 80, 120)
    widths(screen.getByText(`@${row.handle}`), row.handle.length > 20 ? 300 : 40, 80)
  }
}

const key = (name: string) => fireEvent.keyDown(screen.getByRole('textbox'), { key: name })
const tooltip = () => screen.queryByRole('tooltip')?.textContent ?? null

describe('a cut name in a list moved by the arrow keys', () => {
  test('shows at once on the row the arrow keys reach', () => {
    renderList()
    key('ArrowDown')
    expect(tooltip()).toBe('Maximiliane Alexandra von Hohenberg')
  })

  test('none on the row the list opens with', () => {
    renderList()
    widths(screen.getByText('Anna Petrova'), 300, 120)
    expect(tooltip()).toBeNull()
  })

  test('none on a row whose name fits', () => {
    renderList()
    key('ArrowDown')
    key('ArrowUp')
    expect(tooltip()).toBeNull()
  })

  test('moves with the highlight', () => {
    renderList()
    key('ArrowDown')
    key('ArrowDown')
    expect(screen.getAllByRole('tooltip')).toHaveLength(1)
    expect(tooltip()).toBe('@mark.ellis.of.the.sales.department')
  })

  test('the name, when both the name and the handle are cut', () => {
    renderList()
    key('ArrowDown')
    key('ArrowDown')
    key('ArrowDown')
    expect(screen.getAllByRole('tooltip')).toHaveLength(1)
    expect(tooltip()).toBe('Bartholomew Montgomery-Smythe')
  })

  test('goes as text is typed', () => {
    renderList()
    key('ArrowDown')
    key('a')
    expect(tooltip()).toBeNull()
  })

  test('goes as the pointer moves', () => {
    renderList()
    key('ArrowDown')
    fireEvent.pointerMove(window, { clientX: 10, clientY: 10 })
    expect(tooltip()).toBeNull()
  })

  test('stays when the pointer stands still, as after the list scrolls under it', () => {
    renderList()
    fireEvent.pointerMove(window, { clientX: 10, clientY: 10 })
    key('ArrowDown')
    fireEvent.pointerMove(window, { clientX: 10, clientY: 10 })
    expect(tooltip()).toBe('Maximiliane Alexandra von Hohenberg')
  })

  test('a row the pointer highlights waits as the pointer does', () => {
    vi.useFakeTimers()
    try {
      renderList()
      const row = screen.getAllByRole('option')[1]
      fireEvent.pointerMove(row, { clientX: 5, clientY: 5 })
      fireEvent.pointerMove(screen.getByText('Maximiliane Alexandra von Hohenberg'), { clientX: 6, clientY: 6 })
      expect(tooltip()).toBeNull()
      act(() => { vi.advanceTimersByTime(400) })
      expect(tooltip()).toBe('Maximiliane Alexandra von Hohenberg')
    } finally {
      vi.useRealTimers()
    }
  })

  test('the name is not read twice', () => {
    renderList()
    key('ArrowDown')
    const [trigger] = screen.getAllByText('Maximiliane Alexandra von Hohenberg')
    expect(trigger.closest('[role="option"]')).not.toBeNull()
    expect(trigger.hasAttribute('aria-describedby')).toBe(false)
  })
})
