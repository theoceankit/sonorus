import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { Button } from '../Button/Button'
import { Menu, MenuAction } from '../Menu/Menu'
import { Tooltip, TooltipGroup, type TooltipPlacement } from './Tooltip'

afterEach(() => { vi.useRealTimers() })

const tip = (placement?: TooltipPlacement) => render(
  <OverlayProvider>
    <Tooltip text="Reassign speaker" placement={placement}><Button>Target</Button></Tooltip>
    <Tooltip text="Other tip"><Button>Other</Button></Tooltip>
  </OverlayProvider>,
)
const target = () => screen.getByRole('button', { name: 'Target' })
const passed = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

test('a pointer shows it after 300 ms', () => {
  vi.useFakeTimers()
  tip()
  fireEvent.pointerMove(target())
  passed(250)
  expect(screen.queryByRole('tooltip')).toBeNull()
  passed(100)
  expect(screen.getByRole('tooltip').textContent).toBe('Reassign speaker')
})

test('the next one right after another shows at once', () => {
  vi.useFakeTimers()
  tip()
  fireEvent.pointerMove(target())
  passed(350)
  fireEvent.pointerMove(screen.getByRole('button', { name: 'Other' }))
  passed(10)
  expect(screen.getByRole('tooltip').textContent).toBe('Other tip')
})

test('keyboard focus shows it at once and names the control', async () => {
  tip()
  await userEvent.tab()
  expect(document.activeElement).toBe(target())
  expect(screen.getByRole('tooltip').textContent).toBe('Reassign speaker')
  expect(target().getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id)
})

// As a Radix list does: the row the pointer moves over takes the focus.
describe('focus a list gives to the row under the pointer', () => {
  const rows = () => render(
    <OverlayProvider>
      {['First row', 'Second row'].map(label => (
        <Tooltip key={label} text={`${label} tip`}>
          <button type="button" onPointerMove={event => event.currentTarget.focus()}>{label}</button>
        </Tooltip>
      ))}
    </OverlayProvider>,
  )
  const row = (name: string) => screen.getByRole('button', { name })

  test('waits as for the pointer', () => {
    vi.useFakeTimers()
    rows()
    fireEvent.pointerMove(row('First row'))
    expect(document.activeElement).toBe(row('First row'))
    passed(250)
    expect(screen.queryByRole('tooltip')).toBeNull()
    passed(100)
    expect(screen.getByRole('tooltip').textContent).toBe('First row tip')
  })

  test('an arrow key from there shows the next one at once', () => {
    vi.useFakeTimers()
    rows()
    fireEvent.pointerMove(row('First row'))
    fireEvent.keyDown(row('First row'), { key: 'ArrowDown' })
    act(() => row('Second row').focus())
    expect(screen.getByRole('tooltip').textContent).toBe('Second row tip')
  })

  test('an arrow key that brings the focus back under the resting pointer shows it at once', () => {
    vi.useFakeTimers()
    rows()
    fireEvent.pointerMove(row('First row'))
    fireEvent.keyDown(row('First row'), { key: 'ArrowDown' })
    act(() => row('Second row').focus())
    fireEvent.keyDown(row('Second row'), { key: 'ArrowUp' })
    act(() => row('First row').focus())
    expect(screen.getByRole('tooltip').textContent).toBe('First row tip')
  })
})

test('Escape hides it', async () => {
  tip()
  await userEvent.tab()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('tooltip')).toBeNull()
})

describe('focus a menu gives back to its button', () => {
  const withMenu = () => render(
    <OverlayProvider>
      <Menu trigger={<Tooltip text="More actions"><Button>More</Button></Tooltip>}>
        <MenuAction>Rename</MenuAction>
      </Menu>
      <Button>Elsewhere</Button>
    </OverlayProvider>,
  )
  const more = () => screen.getByRole('button', { name: 'More' })
  const shown = () => screen.queryByRole('tooltip', { hidden: true })?.textContent ?? null

  test.each([
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['an item', () => userEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))],
  ])('shows no tooltip after %s', async (_, close) => {
    withMenu()
    await userEvent.click(more())
    await close()
    await waitFor(() => expect(document.activeElement).toBe(more()))
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))
    expect(shown()).toBeNull()
  })

  test('keyboard focus on it afterwards shows the tooltip', async () => {
    withMenu()
    await userEvent.click(more())
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(document.activeElement).toBe(more()))
    await userEvent.tab()
    await userEvent.tab({ shift: true })
    expect(document.activeElement).toBe(more())
    expect(shown()).toBe('More actions')
  })
})

test.each([
  ['above', 'top', true],
  ['below', 'bottom', true],
  ['none', 'top', false],
] as const)('placement %s asks for the %s side, arrow %s', async (placement, side, arrow) => {
  tip(placement)
  await userEvent.tab()
  const content = document.querySelector('[data-side]')
  expect(content?.getAttribute('data-side')).toBe(side)
  expect(Boolean(content?.querySelector('svg'))).toBe(arrow)
})

const group = () => render(
  <OverlayProvider>
    <TooltipGroup>
      <div>
        <Tooltip text="Back"><Button>Back</Button></Tooltip>
        <span data-testid="gap" />
        <Tooltip text="Forward"><Button>Forward</Button></Tooltip>
      </div>
    </TooltipGroup>
    <Button>Outside</Button>
  </OverlayProvider>,
)
const button = (name: string) => screen.getByRole('button', { name })
const tooltips = () => screen.queryAllByRole('tooltip').map(tooltip => tooltip.textContent)
// Radix places a tooltip once a promise has settled, and only then it takes over.
const waited = (ms: number) => act(async () => { vi.advanceTimersByTime(ms) })
// As a browser does: out of one element into the next, then a move over it.
const move = (from: Element, to: Element) => {
  fireEvent.pointerOut(from, { relatedTarget: to })
  fireEvent.pointerOver(to, { relatedTarget: from })
  fireEvent.pointerMove(to)
}

test('in a group the next control takes the tooltip at once, however long the last was shown', async () => {
  vi.useFakeTimers()
  group()
  fireEvent.pointerMove(button('Back'))
  await waited(350)
  expect(tooltips()).toEqual(['Back'])
  await waited(1000)
  move(button('Back'), button('Forward'))
  await waited(10)
  expect(tooltips()).toEqual(['Forward'])
  expect(button('Forward').getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id)
})

test('the tooltip of a group stays over a gap and goes once the pointer leaves the group', async () => {
  vi.useFakeTimers()
  group()
  fireEvent.pointerMove(button('Back'))
  await waited(350)
  move(button('Back'), screen.getByTestId('gap'))
  await waited(500)
  expect(tooltips()).toEqual(['Back'])
  move(screen.getByTestId('gap'), button('Outside'))
  await waited(500)
  expect(tooltips()).toEqual([])
})

test('a control of a group shows its tooltip again after the pointer has left it', async () => {
  vi.useFakeTimers()
  group()
  fireEvent.pointerMove(button('Back'))
  await waited(350)
  move(button('Back'), screen.getByTestId('gap'))
  move(screen.getByTestId('gap'), button('Outside'))
  await waited(1000)
  move(button('Outside'), button('Back'))
  await waited(350)
  expect(tooltips()).toEqual(['Back'])
})

test('keyboard focus passes the tooltip of a group to the next control', async () => {
  group()
  await userEvent.tab()
  expect(tooltips()).toEqual(['Back'])
  await userEvent.tab()
  expect(document.activeElement).toBe(button('Forward'))
  expect(tooltips()).toEqual(['Forward'])
  expect(button('Forward').getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id)
})

describe('a second line', () => {
  const withDetail = (detail: string) => render(
    <OverlayProvider>
      <Tooltip text="Team call.m4a" detail={detail}><Button>Rename Team call.m4a</Button></Tooltip>
    </OverlayProvider>,
  )

  test('shows under the text, breaking a path only after its separators', async () => {
    withDetail('/home/me/Calls/Team call.m4a')
    await userEvent.tab()
    const shown = document.querySelector('[data-radix-popper-content-wrapper]')!
    const lines = [...shown.querySelectorAll(':is(.text, .detail)')].map(line => line.textContent)
    expect(lines.map(line => line?.replace(/\u00a0/g, ' '))).toEqual(['Team call.m4a', '/home/me/Calls/Team call.m4a'])
    const detail = shown.querySelector('.detail')!
    expect(detail.innerHTML).toBe('/<wbr>home/<wbr>me/<wbr>Calls/<wbr>Team&nbsp;call.m4a')
  })

  test('a path does not break at its spaces or hyphens', async () => {
    withDetail('/home/me/Day two-b/Team call.m4a')
    await userEvent.tab()
    expect(document.querySelector('.detail')!.textContent).toBe('/home/me/Day\u00a0two\u2011b/Team\u00a0call.m4a')
    // A screen reader hears the path as it is.
    expect(document.getElementById(screen.getByRole('button').getAttribute('aria-describedby')!)?.textContent).toBe('/home/me/Day two-b/Team call.m4a')
  })

  test('it lets the pointer through to the row it covers and goes as the pointer leaves the control', () => {
    vi.useFakeTimers()
    withDetail('/home/me/Calls/Team call.m4a')
    fireEvent.pointerMove(screen.getByRole('button'))
    passed(350)
    expect(document.querySelector('[data-radix-popper-content-wrapper] > .passThrough')).toBeTruthy()
    fireEvent.pointerLeave(screen.getByRole('button'), { clientX: 10, clientY: -20 })
    passed(10)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  test('the control is described by the second line only: its name is already the first', async () => {
    withDetail('C:\\Calls\\Team call.m4a')
    await userEvent.tab()
    const described = screen.getByRole('button').getAttribute('aria-describedby')
    expect(document.getElementById(described!)?.textContent).toBe('C:\\Calls\\Team call.m4a')
  })
})

describe('the whole of a name cut to fit', () => {
  // jsdom has no layout: the width of the text and of its place are given.
  const widths = (element: HTMLElement, text: number, place: number) => {
    Object.defineProperty(element, 'scrollWidth', { configurable: true, value: text })
    Object.defineProperty(element, 'clientWidth', { configurable: true, value: place })
  }
  const name = (full: string) => render(
    <OverlayProvider>
      <Tooltip text={full} whenCut><button type="button"><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{full}</span></button></Tooltip>
    </OverlayProvider>,
  )
  const nameIn = (full: string) => screen.getByText(full, { selector: 'span' })

  test('shows when the name is cut', async () => {
    name('Studio microphone of the meeting room')
    widths(nameIn('Studio microphone of the meeting room'), 300, 120)
    await userEvent.tab()
    expect(screen.getByRole('tooltip').textContent).toBe('Studio microphone of the meeting room')
  })

  test('does not show when the name fits', async () => {
    name('Mic')
    widths(nameIn('Mic'), 30, 120)
    await userEvent.tab()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  test('a pointer shows it after the same wait', () => {
    vi.useFakeTimers()
    name('Studio microphone of the meeting room')
    widths(nameIn('Studio microphone of the meeting room'), 300, 120)
    fireEvent.pointerMove(screen.getByRole('button'))
    passed(250)
    expect(screen.queryByRole('tooltip')).toBeNull()
    passed(100)
    expect(screen.getByRole('tooltip').textContent).toBe('Studio microphone of the meeting room')
  })

  test('a name that fits counts as no tooltip shown: the next cut one waits as well', () => {
    vi.useFakeTimers()
    render(
      <OverlayProvider>
        {['Mic', 'Studio microphone of the meeting room'].map(full => (
          <Tooltip key={full} text={full} whenCut><button type="button"><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{full}</span></button></Tooltip>
        ))}
      </OverlayProvider>,
    )
    widths(nameIn('Mic'), 30, 120)
    widths(nameIn('Studio microphone of the meeting room'), 300, 120)
    const [fits, cut] = screen.getAllByRole('button')
    fireEvent.pointerMove(fits)
    fireEvent.pointerMove(fits)
    passed(350)
    fireEvent.pointerLeave(fits)
    fireEvent.pointerMove(cut)
    passed(250)
    expect(screen.queryByRole('tooltip')).toBeNull()
    passed(100)
    expect(screen.getByRole('tooltip').textContent).toBe('Studio microphone of the meeting room')
  })

  test('the control is not described by the name it is already named by', async () => {
    name('Studio microphone of the meeting room')
    widths(nameIn('Studio microphone of the meeting room'), 300, 120)
    await userEvent.tab()
    expect(screen.getByRole('tooltip').textContent).toBe('Studio microphone of the meeting room')
    const described = screen.getByRole('button').getAttribute('aria-describedby')
    expect(described ? document.getElementById(described) : null).toBeNull()
  })

  // It may cover the row above, which the pointer then reaches through it.
  test('goes as soon as the pointer leaves the name', () => {
    vi.useFakeTimers()
    name('Studio microphone of the meeting room')
    widths(nameIn('Studio microphone of the meeting room'), 300, 120)
    fireEvent.pointerMove(screen.getByRole('button'))
    passed(350)
    expect(screen.getByRole('tooltip')).toBeTruthy()
    fireEvent.pointerLeave(screen.getByRole('button'), { clientX: 10, clientY: -20 })
    passed(10)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  test('text that only overflows, with no ellipsis, is not cut', async () => {
    render(
      <OverlayProvider>
        <Tooltip text="Scrolled" whenCut><button type="button"><span style={{ overflow: 'auto' }}>Scrolled</span></button></Tooltip>
      </OverlayProvider>,
    )
    widths(screen.getByText('Scrolled', { selector: 'span' }), 300, 120)
    await userEvent.tab()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})
