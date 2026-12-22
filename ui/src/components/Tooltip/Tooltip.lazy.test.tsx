import type * as RadixTooltip from '@radix-ui/react-tooltip'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { returnFocus, Tooltip } from './Tooltip'

// Counts the tooltips Radix has mounted.
const mounted = vi.hoisted(() => new Set<string>())
vi.mock('@radix-ui/react-tooltip', async original => {
  const radix = await original<typeof import('@radix-ui/react-tooltip')>()
  const { useId } = await import('react')
  const Root = (props: RadixTooltip.TooltipProps) => {
    mounted.add(useId())
    return radix.Root(props)
  }
  return { ...radix, Root }
})
const rootsMounted = () => mounted.size

beforeEach(() => { mounted.clear() })
afterEach(() => { vi.useRealTimers() })

const passed = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
// jsdom has no layout: the width of the text and of its place are given.
const cut = (element: HTMLElement) => {
  Object.defineProperty(element, 'scrollWidth', { configurable: true, value: 300 })
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: 120 })
}
const NAMES = Array.from({ length: 20 }, (_, i) => `Studio microphone of meeting room ${i + 1}`)
const rows = () => render(
  <OverlayProvider>
    {NAMES.map(full => (
      <Tooltip key={full} text={full} whenCut>
        <button type="button"><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{full}</span></button>
      </Tooltip>
    ))}
  </OverlayProvider>,
)
const row = (i: number) => screen.getAllByRole('button')[i]
const cutAll = () => NAMES.forEach(full => cut(screen.getByText(full)))

// A long list mounts a tooltip only for the row the pointer or the focus comes to.
describe('a name cut to fit mounts its tooltip on the first pointer or focus', () => {
  test('nothing of it is mounted before', () => {
    rows()
    expect(rootsMounted()).toBe(0)
  })

  test('a pointer mounts the one of its row and shows it after the usual wait, with no further move', () => {
    vi.useFakeTimers()
    rows()
    cutAll()
    const before = row(3)
    fireEvent.pointerMove(before)
    expect(rootsMounted()).toBe(1)
    passed(250)
    expect(screen.queryByRole('tooltip')).toBeNull()
    passed(100)
    expect(screen.getByRole('tooltip').textContent).toBe(NAMES[3])
    // The row is the same element: its hover, focus and the refs to it stay.
    expect(row(3)).toBe(before)
  })

  test('keyboard focus mounts it and shows it at once, the focus staying on the row', () => {
    rows()
    cutAll()
    const before = row(5)
    act(() => before.focus())
    expect(screen.getByRole('tooltip').textContent).toBe(NAMES[5])
    expect(row(5)).toBe(before)
    expect(document.activeElement).toBe(before)
    expect(rootsMounted()).toBe(1)
  })

  test('the name is not described a second time on the first focus either', () => {
    rows()
    cutAll()
    act(() => row(0).focus())
    expect(screen.getByRole('tooltip')).toBeTruthy()
    const described = row(0).getAttribute('aria-describedby')
    expect(described ? document.getElementById(described) : null).toBeNull()
  })

  test('focus given back shows nothing the first time either', () => {
    rows()
    cutAll()
    act(() => returnFocus(row(2)))
    expect(document.activeElement).toBe(row(2))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  test('focus a list gives to the row under the pointer waits as the pointer does', () => {
    vi.useFakeTimers()
    render(
      <OverlayProvider>
        <Tooltip text={NAMES[0]} whenCut>
          <button type="button" onPointerMove={event => event.currentTarget.focus()}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{NAMES[0]}</span>
          </button>
        </Tooltip>
      </OverlayProvider>,
    )
    cut(screen.getByText(NAMES[0]))
    fireEvent.pointerMove(row(0))
    expect(document.activeElement).toBe(row(0))
    passed(250)
    expect(screen.queryByRole('tooltip')).toBeNull()
    passed(100)
    expect(screen.getByRole('tooltip').textContent).toBe(NAMES[0])
  })

  test('a name that fits mounts nothing visible and shows nothing', async () => {
    rows()
    await userEvent.tab()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  test('a tooltip opened from outside is mounted at once', () => {
    render(
      <OverlayProvider>
        <Tooltip text={NAMES[0]} whenCut open><button type="button">{NAMES[0]}</button></Tooltip>
      </OverlayProvider>,
    )
    expect(screen.getByRole('tooltip').textContent).toBe(NAMES[0])
  })

  // As ContextMenu.Trigger or Select.Trigger do with asChild.
  test('props from above reach the row before and after the tooltip is mounted', () => {
    const outer = vi.fn()
    const own = vi.fn()
    const ref = createRef<HTMLButtonElement>()
    const ownRef = createRef<HTMLButtonElement>()
    render(
      <OverlayProvider>
        <Tooltip text={NAMES[0]} whenCut ref={ref} className="outer" data-state="open" onClick={outer}>
          <button type="button" ref={ownRef} className="own" onClick={own}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{NAMES[0]}</span>
          </button>
        </Tooltip>
      </OverlayProvider>,
    )
    const button = row(0)
    expect([ref.current, ownRef.current]).toEqual([button, button])
    expect(button.className).toBe('outer own')
    expect(button.getAttribute('data-state')).toBe('open')
    fireEvent.click(button)
    expect([own.mock.calls.length, outer.mock.calls.length]).toEqual([1, 1])
    cut(screen.getByText(NAMES[0]))
    fireEvent.pointerMove(button)
    expect(rootsMounted()).toBe(1)
    expect([ref.current, ownRef.current]).toEqual([button, button])
    expect(button.className).toBe('outer own')
    expect(button.getAttribute('data-state')).toBe('open')
    fireEvent.click(button)
    expect([own.mock.calls.length, outer.mock.calls.length]).toEqual([2, 2])
  })
})
