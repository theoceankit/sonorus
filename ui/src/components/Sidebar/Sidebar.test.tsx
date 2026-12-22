import { act, createEvent, fireEvent, render as renderBare, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactElement } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { MenuAction } from '../Menu/Menu'
import { Sidebar, type SidebarFolder, type SidebarRecording, type SidebarSection, type SidebarSlot } from './Sidebar'

// Titles cut to fit show in tooltips, which need the provider of the app.
const render = (ui: ReactElement) => renderBare(ui, { wrapper: OverlayProvider })

const recording = (id: number, title: string) => ({ id, title, speakers: [], isNew: false })
const SECTIONS: SidebarSection[] = [
  { title: 'This week', rows: [recording(1, 'Design review'), recording(2, 'Call with Mark')] },
  { title: 'Earlier', rows: [recording(3, 'Quarterly numbers')] },
]

test('shows the sections in order with their recordings', () => {
  render(<Sidebar sections={SECTIONS} />)
  const [week, earlier] = screen.getAllByRole('region')
  expect(within(week).getByText('This week')).toBeTruthy()
  expect(within(week).getAllByRole('button')).toHaveLength(2)
  expect(within(earlier).getByRole('button', { name: /Quarterly numbers/ })).toBeTruthy()
})

test('a click opens the recording', async () => {
  const onOpen = vi.fn()
  render(<Sidebar sections={SECTIONS} onOpen={onOpen} />)
  await userEvent.click(screen.getByRole('button', { name: /Call with Mark/ }))
  expect(onOpen).toHaveBeenCalledWith(2)
})

test('marks the open recording only, and it alone is selected', () => {
  render(<Sidebar sections={SECTIONS} currentId={3} />)
  const current = screen.getAllByRole('button').filter(b => b.getAttribute('aria-current'))
  expect(current.map(b => b.textContent)).toEqual(['Quarterly numbers'])
  expect(screen.getAllByRole('button', { pressed: true }).map(b => b.textContent)).toEqual(['Quarterly numbers'])
})

test('loading shows nothing at all', () => {
  render(<Sidebar state="loading" />)
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByText('No recordings yet')).toBeNull()
})

test('an empty list says so', () => {
  render(<Sidebar />)
  expect(screen.getByText('No recordings yet')).toBeTruthy()
})

test('an error offers a retry', async () => {
  const onRetry = vi.fn()
  render(<Sidebar state="error" onRetry={onRetry} />)
  expect(screen.getByText('Could not load recordings')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(onRetry).toHaveBeenCalledOnce()
})

test('shows what it is given above the list; nothing given takes no room', () => {
  const { container, rerender } = render(<Sidebar sections={SECTIONS} top={<p>Queue here</p>} />)
  const slot = screen.getByText('Queue here').parentElement!
  expect(slot.compareDocumentPosition(screen.getByText('This week')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const Nothing = () => null
  rerender(<Sidebar sections={SECTIONS} top={<Nothing />} />)
  expect(container.querySelector(':scope > div > div:empty')).not.toBeNull()
})

// ── Menu of a row ─────────────────────────────────────────────────────────────

const rowMenu = (onRename: (id: number) => void = vi.fn()) => ([recording, ...rest]: SidebarRecording[]) => (
  rest.length === 0
    ? <MenuAction onSelect={() => onRename(recording.id)}>{`Rename ${recording.title}`}</MenuAction>
    : <MenuAction>{`Delete ${[recording, ...rest].map(item => item.title).join(', ')}`}</MenuAction>
)
const row = (name: string) => screen.getByRole('button', { name: new RegExp(name) })

test('the contextmenu event of a row opens its menu and does not open the recording', () => {
  const onOpen = vi.fn()
  render(<Sidebar sections={SECTIONS} onOpen={onOpen} rowMenu={rowMenu()} />)
  fireEvent.contextMenu(row('Call with Mark'))
  expect(screen.getByRole('menuitem', { name: 'Rename Call with Mark' })).toBeTruthy()
  expect(onOpen).not.toHaveBeenCalled()
})

test('the row of an open menu looks as under the pointer until it closes', async () => {
  render(<Sidebar sections={SECTIONS} rowMenu={rowMenu()} />)
  fireEvent.contextMenu(row('Call with Mark'))
  expect(row('Call with Mark').className).toMatch(/menuOpen/)
  expect(row('Design review').className).not.toMatch(/menuOpen/)
  await userEvent.keyboard('{Escape}')
  expect(row('Call with Mark').className).not.toMatch(/menuOpen/)
})

test('without a menu the contextmenu event opens nothing', () => {
  render(<Sidebar sections={SECTIONS} />)
  fireEvent.contextMenu(row('Call with Mark'))
  expect(screen.queryByRole('menu')).toBeNull()
})

test('the recording being renamed shows a field and reports what was typed', async () => {
  const onRenameDone = vi.fn()
  render(<Sidebar sections={SECTIONS} renamingId={2} onRenameDone={onRenameDone} />)
  const field = screen.getByRole('textbox', { name: 'Recording title' }) as HTMLInputElement
  expect(field.value).toBe('Call with Mark')
  await userEvent.keyboard('Call with Anna{Enter}')
  expect(onRenameDone).toHaveBeenCalledExactlyOnceWith(2, 'Call with Anna')
})

test('Rename from the menu leaves the focus in the field', async () => {
  const Harness = () => {
    const [renamingId, setRenamingId] = useState<number | null>(null)
    return (
      <>
        <Sidebar sections={SECTIONS} rowMenu={rowMenu(setRenamingId)} renamingId={renamingId} onRenameDone={() => setRenamingId(null)} />
      </>
    )
  }
  render(<Harness />)
  row('Call with Mark').focus()
  fireEvent.contextMenu(row('Call with Mark'))
  await userEvent.keyboard('{ArrowDown}{Enter}')
  await act(() => new Promise(resolve => requestAnimationFrame(resolve)))
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Recording title' }))
  // Done, the focus goes back to the row.
  await userEvent.keyboard('{Escape}')
  await act(() => new Promise(resolve => requestAnimationFrame(resolve)))
  expect(document.activeElement).toBe(row('Call with Mark'))
})

test('a menu opened from the keyboard gives the focus back to its row', async () => {
  render(<Sidebar sections={SECTIONS} rowMenu={rowMenu()} />)
  row('Call with Mark').focus()
  fireEvent.contextMenu(row('Call with Mark'))
  await userEvent.keyboard('{Escape}')
  expect(document.activeElement).toBe(row('Call with Mark'))
  fireEvent.contextMenu(row('Call with Mark'))
  await userEvent.keyboard('{ArrowDown}{Enter}')
  expect(document.activeElement).toBe(row('Call with Mark'))
})


// ── Several rows ──────────────────────────────────────────────────────────────

const ctrl = navigator.platform.match(/mac/i) ? 'Meta' : 'Control'

// The selection as EditorScreen keeps it: null is the open recording alone.
function Selectable({ currentId = 1, initial = null, onOpen = vi.fn(), withMenu = false, sections = SECTIONS }: { currentId?: number; initial?: number[] | null; onOpen?: (id: number) => void; withMenu?: boolean; sections?: SidebarSection[] }) {
  const [selected, setSelected] = useState<number[] | null>(initial)
  return (
    <>
      <Sidebar
        sections={sections}
        currentId={currentId}
        onOpen={onOpen}
        selectedIds={selected ?? undefined}
        onSelectionChange={setSelected}
        rowMenu={withMenu ? rowMenu() : undefined}
      />
    </>
  )
}
const selectedTitles = () => screen.queryAllByRole('button', { pressed: true }).map(b => b.textContent)

test('Ctrl or Cmd with a click adds a row or takes it away, and opens nothing', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  render(<Selectable onOpen={onOpen} />)
  await user.keyboard(`{${ctrl}>}`)
  await user.click(row('Quarterly numbers'))
  expect(selectedTitles()).toEqual(['Design review', 'Quarterly numbers'])
  await user.click(row('Design review'))
  await user.keyboard(`{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Quarterly numbers'])
  expect(onOpen).not.toHaveBeenCalled()
  // The open recording out of the selection stays current, with its own look.
  expect(row('Design review').getAttribute('aria-current')).toBe('true')
  expect(row('Design review').className).toMatch(/current/)
})

test('Shift with a click selects a range across sections, from the row clicked last', async () => {
  const user = userEvent.setup()
  render(<Selectable />)
  await user.keyboard('{Shift>}')
  await user.click(row('Quarterly numbers'))
  await user.keyboard('{/Shift}')
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Quarterly numbers'])
})

test('a plain click opens the recording and leaves only it selected', async () => {
  const onOpen = vi.fn()
  render(<Selectable onOpen={onOpen} initial={[2, 3]} />)
  await userEvent.click(row('Call with Mark'))
  expect(onOpen).toHaveBeenCalledWith(2)
  expect(selectedTitles()).toEqual(['Design review'])
})

test('a click beside the rows clears the selection', async () => {
  render(<Selectable initial={[2, 3]} />)
  await userEvent.click(screen.getByText('Earlier'))
  expect(selectedTitles()).toEqual(['Design review'])
})

test('the arrows, Home and End move between rows across sections, and Shift selects on the way', async () => {
  render(<Selectable />)
  row('Design review').focus()
  await userEvent.keyboard('{ArrowDown}{ArrowDown}')
  expect(document.activeElement).toBe(row('Quarterly numbers'))
  await userEvent.keyboard('{Home}')
  expect(document.activeElement).toBe(row('Design review'))
  expect(selectedTitles()).toEqual(['Design review'])
  await userEvent.keyboard('{Shift>}{ArrowDown}{ArrowDown}{/Shift}')
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Quarterly numbers'])
  await userEvent.keyboard('{Shift>}{ArrowUp}{/Shift}')
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark'])
  await userEvent.keyboard('{End}')
  expect(document.activeElement).toBe(row('Quarterly numbers'))
})

test('Ctrl or Cmd with A selects every row', async () => {
  render(<Selectable />)
  row('Call with Mark').focus()
  await userEvent.keyboard(`{${ctrl}>}a{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Quarterly numbers'])
})

test('without onSelectionChange a click with Ctrl or Shift opens as a plain one', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  render(<Sidebar sections={SECTIONS} currentId={1} onOpen={onOpen} />)
  await user.keyboard(`{${ctrl}>}`)
  await user.click(row('Call with Mark'))
  await user.keyboard(`{/${ctrl}}`)
  expect(onOpen).toHaveBeenCalledWith(2)
})

test('the menu of a selected row is for every selected row, in the order of the list', () => {
  render(<Selectable withMenu initial={[3, 2]} />)
  fireEvent.contextMenu(row('Quarterly numbers'))
  expect(screen.getByRole('menuitem', { name: 'Delete Call with Mark, Quarterly numbers' })).toBeTruthy()
  expect(selectedTitles()).toEqual(['Call with Mark', 'Quarterly numbers'])
})

test('the menu of a row outside the selection is for that row, and the selection goes', () => {
  render(<Selectable withMenu initial={[1, 3]} />)
  fireEvent.contextMenu(row('Call with Mark'))
  expect(screen.getByRole('menuitem', { name: 'Rename Call with Mark' })).toBeTruthy()
  expect(selectedTitles()).toEqual(['Design review'])
})

test('choosing in the menu of the selection keeps the selection', async () => {
  render(<Selectable withMenu initial={[2, 3]} />)
  fireEvent.contextMenu(row('Quarterly numbers'))
  await userEvent.click(screen.getByRole('menuitem', { name: /Delete/ }))
  expect(selectedTitles()).toEqual(['Call with Mark', 'Quarterly numbers'])
})

test('with only the open recording selected, Shift starts from the open row on a click and from the focused row on a key', async () => {
  const user = userEvent.setup()
  render(<Selectable />)
  // An anchor left from before: the selection was cleared since (Escape, in the app).
  await user.keyboard(`{${ctrl}>}`)
  await user.click(row('Quarterly numbers'))
  await user.keyboard(`{/${ctrl}}`)
  await user.click(screen.getByText('Earlier'))
  expect(selectedTitles()).toEqual(['Design review'])
  row('Call with Mark').focus()
  await user.keyboard('{Shift>}{ArrowDown}{/Shift}')
  expect(selectedTitles()).toEqual(['Call with Mark', 'Quarterly numbers'])
  await user.click(screen.getByText('Earlier'))
  await user.keyboard('{Shift>}')
  await user.click(row('Call with Mark'))
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark'])
  // The next range starts from the open row too.
  await user.click(row('Quarterly numbers'))
  await user.keyboard('{/Shift}')
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Quarterly numbers'])
})


// ── Rows of others ────────────────────────────────────────────────────────────

// A row the sidebar is given whole, such as a job of the queue: it has its own button
// and menu, and is not a recording to select.
const slot = (key: string, title: string, onClick = vi.fn(), onContextMenu = vi.fn()) => ({
  kind: 'slot' as const,
  key,
  row: (
    <div onContextMenu={event => { event.preventDefault(); onContextMenu() }}>
      <button type="button" onClick={onClick}>{title}</button>
      <button type="button">More</button>
    </div>
  ),
})
const WITH_JOBS: SidebarSection[] = [
  { title: 'This week', rows: [slot('a', 'Job A'), recording(1, 'Design review'), recording(2, 'Call with Mark')] },
  { title: 'Earlier', rows: [slot('b', 'Job B'), recording(3, 'Quarterly numbers')] },
]

test('rows of others stand among the recordings, in their sections', () => {
  render(<Sidebar sections={WITH_JOBS} />)
  const [week, earlier] = screen.getAllByRole('region')
  expect(within(week).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Job AMore', 'Design review', 'Call with Mark'])
  expect(within(earlier).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Job BMore', 'Quarterly numbers'])
})

test('the arrows, Home and End go through rows of others; Shift selects recordings only', async () => {
  render(<Selectable sections={WITH_JOBS} />)
  row('Design review').focus()
  await userEvent.keyboard('{Home}')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Job A' }))
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Job B' }))
  await userEvent.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(row('Call with Mark'))
  await userEvent.keyboard('{Shift>}{ArrowDown}{ArrowDown}{/Shift}')
  expect(document.activeElement).toBe(row('Quarterly numbers'))
  expect(selectedTitles()).toEqual(['Call with Mark', 'Quarterly numbers'])
  await userEvent.keyboard('{End}')
  expect(document.activeElement).toBe(row('Quarterly numbers'))
})

test('Ctrl or Cmd with A, and a range with Shift, take recordings only', async () => {
  const user = userEvent.setup()
  render(<Selectable sections={WITH_JOBS} />)
  screen.getByRole('button', { name: 'Job A' }).focus()
  await user.keyboard(`{${ctrl}>}a{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Quarterly numbers'])
  await user.click(screen.getByText('Earlier'))
  await user.keyboard('{Shift>}')
  await user.click(row('Quarterly numbers'))
  await user.keyboard('{/Shift}')
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Quarterly numbers'])
})

test('a click or a right click on a row of others clears the selection and is its own', async () => {
  const onClick = vi.fn()
  const onContextMenu = vi.fn()
  const sections: SidebarSection[] = [{ title: 'This week', rows: [slot('a', 'Job A', onClick, onContextMenu), recording(1, 'Design review'), recording(2, 'Call with Mark')] }]
  const onOpen = vi.fn()
  const user = userEvent.setup()
  render(<Selectable sections={sections} initial={[1, 2]} onOpen={onOpen} withMenu />)
  await user.click(screen.getByRole('button', { name: 'Job A' }))
  expect(onClick).toHaveBeenCalledOnce()
  expect(onOpen).not.toHaveBeenCalled()
  expect(selectedTitles()).toEqual(['Design review'])
  await user.keyboard(`{${ctrl}>}`)
  await user.click(row('Call with Mark'))
  await user.keyboard(`{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark'])
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Job A' }))
  expect(onContextMenu).toHaveBeenCalledOnce()
  expect(screen.queryByRole('menuitem')).toBeNull()
  expect(selectedTitles()).toEqual(['Design review'])
})


// ── Jobs selected among themselves ───────────────────────────────────────────

// A row of others that is selected as recordings are, but never with them, such as a job
// of the queue: the sidebar tells it whether it is selected and which rows its menu is for.
const job = (key: string, title: string, onClick: () => void = vi.fn()): SidebarSlot => ({
  kind: 'slot',
  key,
  selectable: true,
  row: ({ selected, menuFor }) => (
    <div onContextMenu={event => event.preventDefault()}>
      <button type="button" aria-pressed={selected} data-menu-for={menuFor.join(',')} onClick={onClick}>{title}</button>
      <button type="button">More</button>
    </div>
  ),
})
const JOBS: SidebarSection[] = [
  { title: 'This week', rows: [job('a', 'Job A'), job('b', 'Job B'), recording(1, 'Design review'), recording(2, 'Call with Mark')] },
  { title: 'Earlier', rows: [recording(3, 'Quarterly numbers'), job('c', 'Job C')] },
]
const jobRow = (title: string) => screen.getByRole('button', { name: title })

// Both selections as EditorScreen keeps them: one of them at most, null is the open row alone.
function Picking({ sections = JOBS, currentId = 1, currentSlotKey = null, collapsed, initialJobs = null }: { sections?: SidebarSection[]; currentId?: number | null; currentSlotKey?: string | null; collapsed?: string[]; initialJobs?: string[] | null }) {
  const [recordings, setRecordings] = useState<number[] | null>(null)
  const [jobs, setJobs] = useState<string[] | null>(initialJobs)
  const [folded, setFolded] = useState<string[]>(collapsed ?? [])
  return (
    <Sidebar
      sections={sections}
      currentId={currentId}
      currentSlotKey={currentSlotKey}
      selectedIds={recordings ?? undefined}
      onSelectionChange={setRecordings}
      selectedSlotKeys={jobs ?? undefined}
      onSlotSelectionChange={setJobs}
      collapsed={folded}
      onCollapsedChange={collapsed === undefined ? undefined : (title, fold) => setFolded(current => (fold ? [...current, title] : current.filter(other => other !== title)))}
    />
  )
}

test('Ctrl or Cmd with a click selects jobs among themselves and opens none', async () => {
  const user = userEvent.setup()
  const onClick = vi.fn()
  const sections: SidebarSection[] = [{ title: 'This week', rows: [job('a', 'Job A', onClick), job('b', 'Job B'), recording(1, 'Design review')] }]
  render(<Picking sections={sections} />)
  expect(selectedTitles()).toEqual(['Design review'])
  await user.keyboard(`{${ctrl}>}`)
  // A job with a recording selected starts the selection anew: jobs only.
  await user.click(jobRow('Job A'))
  expect(selectedTitles()).toEqual(['Job A'])
  await user.click(jobRow('Job B'))
  expect(selectedTitles()).toEqual(['Job A', 'Job B'])
  await user.click(jobRow('Job A'))
  await user.keyboard(`{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Job B'])
  expect(onClick).not.toHaveBeenCalled()
  // The open recording out of the selection stays current.
  expect(row('Design review').getAttribute('aria-current')).toBe('true')
})

test('Ctrl or Cmd with a click on a recording, with jobs selected, starts the selection anew from it', async () => {
  const user = userEvent.setup()
  render(<Picking initialJobs={['a', 'b']} />)
  await user.keyboard(`{${ctrl}>}`)
  await user.click(row('Call with Mark'))
  await user.keyboard(`{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Call with Mark'])
})

test('Shift with a click from a job takes the jobs between and passes over the recordings', async () => {
  const user = userEvent.setup()
  render(<Picking currentId={null} currentSlotKey="a" />)
  expect(selectedTitles()).toEqual(['Job A'])
  await user.keyboard('{Shift>}')
  await user.click(jobRow('Job C'))
  await user.keyboard('{/Shift}')
  expect(selectedTitles()).toEqual(['Job A', 'Job B', 'Job C'])
})

test('a plain click on a job opens it, leaves it alone selected and is where a range starts', async () => {
  const user = userEvent.setup()
  const onClick = vi.fn()
  // The app opens the job clicked: it is current from then on.
  function Opening() {
    const [open, setOpen] = useState<string | null>(null)
    const sections: SidebarSection[] = [{ title: 'This week', rows: [job('a', 'Job A'), job('b', 'Job B', () => { onClick(); setOpen('b') }), recording(1, 'Design review'), job('c', 'Job C')] }]
    return <Picking sections={sections} currentId={open === null ? 1 : null} currentSlotKey={open} initialJobs={['a', 'c']} />
  }
  render(<Opening />)
  await user.click(jobRow('Job B'))
  expect(onClick).toHaveBeenCalledOnce()
  expect(selectedTitles()).toEqual(['Job B'])
  await user.keyboard('{Shift>}')
  await user.click(jobRow('Job C'))
  await user.keyboard('{/Shift}')
  expect(selectedTitles()).toEqual(['Job B', 'Job C'])
})

test('Ctrl or Cmd with A takes every row of the kind in focus', async () => {
  const user = userEvent.setup()
  render(<Picking />)
  jobRow('Job B').focus()
  await user.keyboard(`{${ctrl}>}a{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Job A', 'Job B', 'Job C'])
  row('Call with Mark').focus()
  await user.keyboard(`{${ctrl}>}a{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Quarterly numbers'])
})

test('Shift with an arrow from a job selects jobs on the way and passes over recordings', async () => {
  render(<Picking currentId={null} currentSlotKey="b" />)
  jobRow('Job B').focus()
  await userEvent.keyboard('{Shift>}{ArrowUp}{/Shift}')
  expect(selectedTitles()).toEqual(['Job A', 'Job B'])
  // The range goes on from Job B, the anchor, over the recordings to Job C.
  jobRow('Job B').focus()
  await userEvent.keyboard('{Shift>}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{/Shift}')
  expect(document.activeElement).toBe(jobRow('Job C'))
  expect(selectedTitles()).toEqual(['Job B', 'Job C'])
})

test('the menu of a selected job is for every selected job; of another one, for it alone, and the selection goes', () => {
  render(<Picking initialJobs={['c', 'a']} />)
  fireEvent.contextMenu(jobRow('Job C'))
  expect(jobRow('Job C').dataset.menuFor).toBe('a,c')
  expect(selectedTitles()).toEqual(['Job A', 'Job C'])
  fireEvent.contextMenu(jobRow('Job B'))
  expect(jobRow('Job B').dataset.menuFor).toBe('b')
  expect(selectedTitles()).toEqual(['Design review'])
})

test('a click beside the rows clears a selection of jobs', async () => {
  render(<Picking initialJobs={['a', 'b']} />)
  await userEvent.click(screen.getByText('Earlier'))
  expect(selectedTitles()).toEqual(['Design review'])
})

test('folding a section takes its jobs out of the selection, and Ctrl+A leaves them out', async () => {
  const user = userEvent.setup()
  render(<Picking collapsed={[]} initialJobs={['a', 'c']} />)
  await user.click(header('Earlier'))
  expect(selectedTitles()).toEqual(['Job A'])
  jobRow('Job A').focus()
  await user.keyboard(`{${ctrl}>}a{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Job A', 'Job B'])
})


// ── Folded sections ───────────────────────────────────────────────────────────

const header = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}`) })

// The folded sections as EditorScreen keeps them.
function Foldable({ initial = [], sections = WITH_JOBS, onCollapsedChange = vi.fn() }: { initial?: string[]; sections?: SidebarSection[]; onCollapsedChange?: (title: string, collapsed: boolean) => void }) {
  const [collapsed, setCollapsed] = useState<string[]>(initial)
  const [selected, setSelected] = useState<number[] | null>(null)
  return (
    <Sidebar
      sections={sections}
      currentId={1}
      selectedIds={selected ?? undefined}
      onSelectionChange={setSelected}
      collapsed={collapsed}
      onCollapsedChange={(title, fold) => {
        onCollapsedChange(title, fold)
        setCollapsed(current => (fold ? [...current, title] : current.filter(other => other !== title)))
      }}
    />
  )
}

test('a click on a section header folds it and reports it; another unfolds it', async () => {
  const onCollapsedChange = vi.fn()
  render(<Foldable onCollapsedChange={onCollapsedChange} />)
  expect(header('Earlier').getAttribute('aria-expanded')).toBe('true')
  await userEvent.click(header('Earlier'))
  expect(onCollapsedChange).toHaveBeenLastCalledWith('Earlier', true)
  expect(header('Earlier').getAttribute('aria-expanded')).toBe('false')
  await userEvent.click(header('Earlier'))
  expect(onCollapsedChange).toHaveBeenLastCalledWith('Earlier', false)
  expect(header('Earlier').getAttribute('aria-expanded')).toBe('true')
})

test('a folded section hides its rows, jobs too, and counts them in its header', () => {
  render(<Foldable initial={['This week']} />)
  const [week, earlier] = screen.getAllByRole('region')
  expect(within(week).queryByRole('button', { name: 'Job A' })).toBeNull()
  expect(within(week).queryByRole('button', { name: /Design review/ })).toBeNull()
  expect(header('This week').textContent).toContain('3')
  // An unfolded one has no count.
  expect(header('Earlier').textContent).toBe('Earlier')
  expect(within(earlier).getByRole('button', { name: 'Job B' })).toBeTruthy()
})

test('the arrows, Home and End pass over the rows of a folded section and never stop on a header', async () => {
  render(<Foldable initial={['This week']} sections={SECTIONS.concat([{ title: 'Pinned', rows: [recording(4, 'Pinned one')] }])} />)
  row('Quarterly numbers').focus()
  await userEvent.keyboard('{Home}')
  expect(document.activeElement).toBe(row('Quarterly numbers'))
  await userEvent.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(row('Pinned one'))
  await userEvent.keyboard('{ArrowUp}{ArrowUp}')
  expect(document.activeElement).toBe(row('Quarterly numbers'))
})

test('Ctrl or Cmd with A and a range with Shift leave out the rows of a folded section', async () => {
  const user = userEvent.setup()
  const sections = SECTIONS.concat([{ title: 'Pinned', rows: [recording(4, 'Pinned one')] }])
  render(<Foldable initial={['Earlier']} sections={sections} />)
  row('Design review').focus()
  await user.keyboard(`{${ctrl}>}a{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Pinned one'])
  await user.click(row('Design review'))
  await user.keyboard('{Shift>}')
  await user.click(row('Pinned one'))
  await user.keyboard('{/Shift}')
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Pinned one'])
})

test('folding a section takes its rows out of the selection', async () => {
  const user = userEvent.setup()
  render(<Foldable sections={SECTIONS} />)
  await user.keyboard(`{${ctrl}>}`)
  await user.click(row('Call with Mark'))
  await user.click(row('Quarterly numbers'))
  await user.keyboard(`{/${ctrl}}`)
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark', 'Quarterly numbers'])
  await user.click(header('Earlier'))
  expect(selectedTitles()).toEqual(['Design review', 'Call with Mark'])
  // The open recording stays open when its own section folds.
  await user.click(header('This week'))
  expect(header('This week').getAttribute('aria-expanded')).toBe('false')
})

test('without onCollapsedChange the headers do not fold', () => {
  render(<Sidebar sections={SECTIONS} />)
  expect(screen.queryByRole('button', { name: /^This week/ })).toBeNull()
})

// ── Reordering a section ─────────────────────────────────────────────────────

const PINNED: SidebarSection[] = [
  { title: 'Pinned', reorderable: true, rows: [recording(1, 'Design review'), slot('j', 'Job over a pinned one'), recording(2, 'Call with Mark'), recording(3, 'Quarterly numbers')] },
  { title: 'Earlier', rows: [recording(4, 'Old notes'), recording(5, 'Older notes')] },
]

// jsdom has no layout and gives drag events no pointer position, so every drop
// lands after the row under it.
const dataTransfer = (files = false) => {
  const data = new Map<string, string>()
  if (files) data.set('Files', '')
  return {
    get types() { return [...data.keys()] },
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: 'all',
    dropEffect: 'none',
  }
}
const pinRow = (name: RegExp) => screen.getByRole('button', { name })

test('a row of a reorderable section drags onto another and reports where it went', () => {
  const onMove = vi.fn()
  render(<Sidebar sections={PINNED} onMove={onMove} />)
  const transfer = dataTransfer()
  expect(pinRow(/Design review/).getAttribute('draggable')).toBe('true')
  fireEvent.dragStart(pinRow(/Design review/), { dataTransfer: transfer })
  fireEvent.dragOver(pinRow(/Quarterly numbers/), { dataTransfer: transfer, clientY: 10 })
  expect(pinRow(/Quarterly numbers/).querySelector('[data-place="after"]')).not.toBeNull()
  fireEvent.drop(pinRow(/Quarterly numbers/), { dataTransfer: transfer, clientY: 10 })
  fireEvent.dragEnd(pinRow(/Design review/), { dataTransfer: transfer })
  expect(onMove).toHaveBeenCalledExactlyOnceWith(1, 3, 'after')
  expect(pinRow(/Quarterly numbers/).querySelector('[data-place]')).toBeNull()
})

test('the line stays on the new row when the old row learns it was left only after', () => {
  render(<Sidebar sections={PINNED} onMove={vi.fn()} />)
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/Design review/), { dataTransfer: transfer })
  fireEvent.dragOver(pinRow(/Call with Mark/), { dataTransfer: transfer, clientY: 10 })
  // Over the next row before this one learns it was left, in one go, as browsers do.
  const next = pinRow(/Quarterly numbers/)
  const left = pinRow(/Call with Mark/)
  act(() => {
    fireEvent(next, Object.assign(createEvent.dragOver(next, { clientY: 10 }), { dataTransfer: transfer }))
    fireEvent(left, Object.assign(createEvent.dragLeave(left, { relatedTarget: next }), { dataTransfer: transfer }))
  })
  expect(pinRow(/Quarterly numbers/).querySelector('[data-place="after"]')).not.toBeNull()
  expect(pinRow(/Call with Mark/).querySelector('[data-place]')).toBeNull()
})

test('the line shows as soon as the dragged row enters another, before it moves over it', () => {
  render(<Sidebar sections={PINNED} onMove={vi.fn()} />)
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/Design review/), { dataTransfer: transfer })
  fireEvent.dragEnter(pinRow(/Quarterly numbers/), { dataTransfer: transfer, clientY: 10 })
  expect(pinRow(/Quarterly numbers/).querySelector('[data-place="after"]')).not.toBeNull()
})

test('a drop onto the row itself moves nothing and shows no line', () => {
  const onMove = vi.fn()
  render(<Sidebar sections={PINNED} onMove={onMove} />)
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/Call with Mark/), { dataTransfer: transfer })
  fireEvent.dragOver(pinRow(/Call with Mark/), { dataTransfer: transfer, clientY: 10 })
  expect(pinRow(/Call with Mark/).querySelector('[data-place]')).toBeNull()
  fireEvent.drop(pinRow(/Call with Mark/), { dataTransfer: transfer, clientY: 10 })
  expect(onMove).not.toHaveBeenCalled()
})

test('rows of other sections neither drag nor take a drop', () => {
  const onMove = vi.fn()
  render(<Sidebar sections={PINNED} onMove={onMove} />)
  expect(pinRow(/^Old notes/).getAttribute('draggable')).not.toBe('true')
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/Design review/), { dataTransfer: transfer })
  const over = fireEvent.dragOver(pinRow(/^Old notes/), { dataTransfer: transfer, clientY: 10 })
  expect(over).toBe(true)
  fireEvent.drop(pinRow(/^Old notes/), { dataTransfer: transfer, clientY: 10 })
  expect(onMove).not.toHaveBeenCalled()
})

test('files dragged from outside are not taken by the rows, so the window can take them', () => {
  const onMove = vi.fn()
  render(<Sidebar sections={PINNED} onMove={onMove} />)
  const files = dataTransfer(true)
  expect(fireEvent.dragOver(pinRow(/Call with Mark/), { dataTransfer: files, clientY: 10 })).toBe(true)
  expect(pinRow(/Call with Mark/).querySelector('[data-place]')).toBeNull()
  fireEvent.drop(pinRow(/Call with Mark/), { dataTransfer: files, clientY: 10 })
  expect(onMove).not.toHaveBeenCalled()
})

// ── Merging by a drop onto a row ─────────────────────────────────────────────

// jsdom's drag events take no pointer position from their init: it is set on the event.
const dragAt = (kind: 'dragOver' | 'drop', element: HTMLElement, transfer: ReturnType<typeof dataTransfer>, clientY: number) =>
  fireEvent(element, Object.assign(createEvent[kind](element), { dataTransfer: transfer, clientY }))

// A row 40 high at the top of the page: a pointer at 20 is in its middle.
const standing = (element: HTMLElement) => {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 40, bottom: 40, left: 0, right: 300, width: 300, x: 0, y: 0, toJSON: () => ({}) })
  return element
}

test('with onMerge a recording of any section drags onto another and reports the merge', () => {
  const onMerge = vi.fn()
  render(<Sidebar sections={PINNED} onMove={vi.fn()} onMerge={onMerge} />)
  expect(pinRow(/^Old notes/).getAttribute('draggable')).toBe('true')
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/^Old notes/), { dataTransfer: transfer })
  expect(fireEvent.dragOver(pinRow(/Older notes/), { dataTransfer: transfer, clientY: 10 })).toBe(false)
  expect(pinRow(/Older notes/).querySelector('[data-place="onto"]')).not.toBeNull()
  fireEvent.drop(pinRow(/Older notes/), { dataTransfer: transfer, clientY: 10 })
  fireEvent.dragEnd(pinRow(/^Old notes/), { dataTransfer: transfer })
  expect(onMerge).toHaveBeenCalledExactlyOnceWith(4, 5)
  expect(pinRow(/Older notes/).querySelector('[data-place]')).toBeNull()
})

test('in Pinned the middle of a row merges and its edges move', () => {
  const onMove = vi.fn()
  const onMerge = vi.fn()
  render(<Sidebar sections={PINNED} onMove={onMove} onMerge={onMerge} />)
  const target = standing(pinRow(/Quarterly numbers/))
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/Design review/), { dataTransfer: transfer })
  dragAt('dragOver', target, transfer, 20)
  expect(target.querySelector('[data-place="onto"]')).not.toBeNull()
  dragAt('dragOver', target, transfer, 2)
  expect(target.querySelector('[data-place="before"]')).not.toBeNull()
  dragAt('drop', target, transfer, 38)
  expect(onMove).toHaveBeenCalledExactlyOnceWith(1, 3, 'after')
  fireEvent.dragStart(pinRow(/Design review/), { dataTransfer: transfer })
  dragAt('drop', target, transfer, 20)
  expect(onMerge).toHaveBeenCalledExactlyOnceWith(1, 3)
})

test('a row from another section dropped on a pinned row merges, wherever on the row', () => {
  const onMove = vi.fn()
  const onMerge = vi.fn()
  render(<Sidebar sections={PINNED} onMove={onMove} onMerge={onMerge} />)
  const target = standing(pinRow(/Call with Mark/))
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/^Old notes/), { dataTransfer: transfer })
  dragAt('dragOver', target, transfer, 2)
  expect(target.querySelector('[data-place="onto"]')).not.toBeNull()
  dragAt('drop', target, transfer, 2)
  expect(onMerge).toHaveBeenCalledExactlyOnceWith(4, 2)
  expect(onMove).not.toHaveBeenCalled()
})

test('a row dropped on itself, on a job or on a header merges nothing', () => {
  const onMerge = vi.fn()
  render(<Sidebar sections={PINNED} onMove={vi.fn()} onMerge={onMerge} />)
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/^Old notes/), { dataTransfer: transfer })
  fireEvent.dragOver(pinRow(/^Old notes/), { dataTransfer: transfer, clientY: 10 })
  expect(pinRow(/^Old notes/).querySelector('[data-place]')).toBeNull()
  fireEvent.drop(pinRow(/^Old notes/), { dataTransfer: transfer, clientY: 10 })
  const job = screen.getByRole('button', { name: /Job over a pinned one/ })
  expect(fireEvent.dragOver(job, { dataTransfer: transfer, clientY: 10 })).toBe(true)
  fireEvent.drop(job, { dataTransfer: transfer, clientY: 10 })
  expect(onMerge).not.toHaveBeenCalled()
})

test('a row being merged says so, does not drag and takes no drop', () => {
  const onMerge = vi.fn()
  render(<Sidebar sections={PINNED} onMove={vi.fn()} onMerge={onMerge} mergingIds={[4, 5]} />)
  expect(within(pinRow(/^Old notes/)).getByText('Merging…')).not.toBeNull()
  expect(pinRow(/^Old notes/).getAttribute('draggable')).not.toBe('true')
  const transfer = dataTransfer()
  fireEvent.dragStart(pinRow(/Design review/), { dataTransfer: transfer })
  expect(fireEvent.dragOver(pinRow(/Older notes/), { dataTransfer: transfer, clientY: 10 })).toBe(true)
  fireEvent.drop(pinRow(/Older notes/), { dataTransfer: transfer, clientY: 10 })
  expect(onMerge).not.toHaveBeenCalled()
})

test('Alt with an arrow moves a row of a reorderable section a step, past a row of others', async () => {
  const onMove = vi.fn()
  render(<Sidebar sections={PINNED} onMove={onMove} />)
  expect(pinRow(/Call with Mark/).getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp Alt+ArrowDown')
  pinRow(/Call with Mark/).focus()
  await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}')
  expect(onMove).toHaveBeenLastCalledWith(2, 1, 'before')
  await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}')
  expect(onMove).toHaveBeenLastCalledWith(2, 3, 'after')
  expect(document.activeElement).toBe(pinRow(/Call with Mark/))
})

test('Alt with an arrow does nothing at the ends, nor outside a reorderable section', async () => {
  const onMove = vi.fn()
  render(<Sidebar sections={PINNED} onMove={onMove} />)
  pinRow(/Design review/).focus()
  await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}')
  pinRow(/Quarterly numbers/).focus()
  await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}')
  pinRow(/^Old notes/).focus()
  await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}')
  expect(onMove).not.toHaveBeenCalled()
  expect(pinRow(/^Old notes/).getAttribute('aria-keyshortcuts')).toBeNull()
})

test('a row moved from the keyboard keeps the focus in its new place', async () => {
  function Moving() {
    const [ids, setIds] = useState([1, 2, 3])
    const titles: Record<number, string> = { 1: 'Design review', 2: 'Call with Mark', 3: 'Quarterly numbers' }
    const sections = [{ title: 'Pinned', reorderable: true, rows: ids.map(id => recording(id, titles[id])) }]
    return <Sidebar sections={sections} onMove={(id, target, place) => setIds(current => {
      const rest = current.filter(other => other !== id)
      const at = rest.indexOf(target) + (place === 'after' ? 1 : 0)
      return [...rest.slice(0, at), id, ...rest.slice(at)]
    })} />
  }
  render(<Moving />)
  pinRow(/Quarterly numbers/).focus()
  await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}')
  await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}')
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual(['Quarterly numbers', 'Design review', 'Call with Mark'])
  expect(document.activeElement).toBe(pinRow(/Quarterly numbers/))
})

test('without onMove a reorderable section does not drag', () => {
  render(<Sidebar sections={PINNED} />)
  expect(pinRow(/Design review/).getAttribute('draggable')).not.toBe('true')
  expect(pinRow(/Design review/).getAttribute('aria-keyshortcuts')).toBeNull()
})

// jsdom lays nothing out: every row and header stands 30 px under the one before it,
// in the order of the page, so a row that changes place changes its top.
function withLayout() {
  const original = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const all = Array.from(document.querySelectorAll('[data-flight]'))
    const top = all.indexOf(this) * 30
    return { top, left: 0, bottom: top + 28, right: 200, width: 200, height: 28, x: 0, y: top, toJSON: () => ({}) } as DOMRect
  }
  return () => { Element.prototype.getBoundingClientRect = original }
}
const flying = () => Array.from(document.querySelectorAll<HTMLElement>('[data-flying]'))
  .map(element => `${element.dataset.flight} ${element.dataset.flying}${element.dataset.raised !== undefined ? ' raised' : ''}`)

const BEFORE_PIN: SidebarSection[] = [
  { title: 'This week', rows: [recording(4, 'Old notes'), recording(5, 'Older notes'), recording(6, 'Oldest notes')] },
]
const AFTER_PIN: SidebarSection[] = [
  { title: 'Pinned', reorderable: true, rows: [recording(6, 'Oldest notes')] },
  { title: 'This week', rows: [recording(4, 'Old notes'), recording(5, 'Older notes')] },
]

test('a recording that is pinned flies to Pinned above the rows it passes, the header fades in', () => {
  const restore = withLayout()
  const { rerender } = render(<Sidebar sections={BEFORE_PIN} onMove={vi.fn()} />)
  expect(flying()).toEqual([])
  rerender(<Sidebar sections={AFTER_PIN} onMove={vi.fn()} />)
  expect(flying()).toEqual([
    'head:Pinned arrive',
    'rec:6 fly raised',
    'head:This week fly',
    'rec:4 fly',
    'rec:5 fly',
  ])
  restore()
})

test('a recording that is unpinned flies back', () => {
  const restore = withLayout()
  const { rerender } = render(<Sidebar sections={AFTER_PIN} onMove={vi.fn()} />)
  rerender(<Sidebar sections={BEFORE_PIN} onMove={vi.fn()} />)
  expect(flying()).toEqual(['head:This week fly', 'rec:4 fly', 'rec:5 fly', 'rec:6 fly raised'])
  restore()
})

test('a move within Pinned flies the rows that changed place', () => {
  const restore = withLayout()
  const sections = (ids: number[]): SidebarSection[] => [
    { title: 'Pinned', reorderable: true, rows: ids.map(id => recording(id, `Recording ${id}`)) },
  ]
  const { rerender } = render(<Sidebar sections={sections([1, 2, 3])} onMove={vi.fn()} />)
  rerender(<Sidebar sections={sections([2, 1, 3])} onMove={vi.fn()} />)
  expect(flying()).toEqual(['rec:2 fly raised', 'rec:1 fly raised'])
  restore()
})

test('nothing flies when what changed is not where a recording is pinned', () => {
  const restore = withLayout()
  const { rerender } = render(<Sidebar sections={AFTER_PIN} currentId={4} onMove={vi.fn()} />)
  rerender(<Sidebar sections={AFTER_PIN} currentId={5} onMove={vi.fn()} />)
  rerender(<Sidebar sections={[AFTER_PIN[0], { title: 'This week', rows: [recording(9, 'New one'), recording(4, 'Old notes'), recording(5, 'Older notes')] }]} currentId={5} onMove={vi.fn()} />)
  expect(flying()).toEqual([])
  restore()
})

test('a flight ends: the row is let go once its move is over', () => {
  const restore = withLayout()
  const { rerender } = render(<Sidebar sections={BEFORE_PIN} onMove={vi.fn()} />)
  rerender(<Sidebar sections={AFTER_PIN} onMove={vi.fn()} />)
  const moved = document.querySelector<HTMLElement>('[data-flight="rec:6"]')!
  fireEvent.transitionEnd(moved, { propertyName: 'transform' })
  expect(moved.dataset.flying).toBeUndefined()
  expect(moved.style.transform).toBe('')
  const header = document.querySelector<HTMLElement>('[data-flight="head:Pinned"]')!
  // jsdom has no AnimationEvent, so React listens for the prefixed name there.
  fireEvent(header, new Event(typeof AnimationEvent === 'undefined' ? 'webkitAnimationEnd' : 'animationend', { bubbles: true }))
  expect(header.dataset.flying).toBeUndefined()
  restore()
})

test('a row flying past its section is not cut by the box its section folds in', () => {
  render(<Sidebar sections={AFTER_PIN} collapsed={[]} onCollapsedChange={vi.fn()} />)
  const box = document.querySelector('[data-flight="rec:4"]')!.closest('ul')!.parentElement!.parentElement!
  expect(box.dataset.unclipped).toBe('')
})

// ── Folders ──────────────────────────────────────────────────────────────────

const folder = (id: number, name: string, expanded: boolean, rows: SidebarFolder['rows']): SidebarFolder => ({ kind: 'folder', id, name, expanded, rows })
const inFolder = (id: number, title: string, folderId: number) => ({ ...recording(id, title), folderId })
const withFolders = (acmeOpen: boolean, acme = [inFolder(1, 'Kick-off', 7), inFolder(2, 'Customer call', 7)], loose = [recording(4, 'Old notes'), recording(5, 'Older notes')]): SidebarSection[] => [
  { title: 'Folders', rows: [folder(7, 'Acme', acmeOpen, acme), folder(8, 'Hiring', false, [])] },
  { title: 'Earlier', rows: loose },
]
const rowNamed = (name: RegExp) => screen.getByRole('button', { name })

test('a click on a folder unfolds it or folds it; its recordings show only unfolded', async () => {
  const onExpanded = vi.fn()
  const { rerender } = render(<Sidebar sections={withFolders(false)} onFolderExpandedChange={onExpanded} />)
  expect(screen.queryByRole('button', { name: /Kick-off/ })).toBeNull()
  await userEvent.click(rowNamed(/^Acme/))
  expect(onExpanded).toHaveBeenLastCalledWith(7, true)
  rerender(<Sidebar sections={withFolders(true)} onFolderExpandedChange={onExpanded} />)
  expect(within(screen.getByRole('list', { name: 'Acme' })).getAllByRole('button')).toHaveLength(2)
  await userEvent.click(rowNamed(/^Acme/))
  expect(onExpanded).toHaveBeenLastCalledWith(7, false)
})

test('the arrows go through a folder and its recordings; Left and Right fold, unfold and go to it', async () => {
  const onExpanded = vi.fn()
  render(<Sidebar sections={withFolders(true)} onFolderExpandedChange={onExpanded} />)
  rowNamed(/^Acme/).focus()
  await userEvent.keyboard('{ArrowDown}{ArrowDown}')
  expect(document.activeElement).toBe(rowNamed(/Customer call/))
  await userEvent.keyboard('{ArrowLeft}')
  expect(document.activeElement).toBe(rowNamed(/^Acme/))
  await userEvent.keyboard('{ArrowRight}')
  expect(onExpanded).not.toHaveBeenCalled()
  await userEvent.keyboard('{ArrowLeft}')
  expect(onExpanded).toHaveBeenCalledExactlyOnceWith(7, false)
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowRight}')
  expect(document.activeElement).toBe(rowNamed(/^Hiring/))
  expect(onExpanded).toHaveBeenLastCalledWith(8, true)
})

test('Ctrl or Cmd with A takes the recordings of unfolded folders alone, and folding takes them out', async () => {
  const onSelectionChange = vi.fn()
  const { rerender } = render(<Sidebar sections={withFolders(true)} onSelectionChange={onSelectionChange} />)
  rowNamed(/Old notes/).focus()
  fireEvent.keyDown(rowNamed(/Old notes/), { key: 'a', ctrlKey: true })
  expect(onSelectionChange).toHaveBeenLastCalledWith([1, 2, 4, 5])
  rerender(<Sidebar sections={withFolders(true)} onSelectionChange={onSelectionChange} selectedIds={[1, 4]} />)
  await userEvent.click(rowNamed(/^Acme/))
  expect(onSelectionChange).toHaveBeenLastCalledWith([4])
  rerender(<Sidebar sections={withFolders(false)} onSelectionChange={onSelectionChange} />)
  fireEvent.keyDown(rowNamed(/Old notes/), { key: 'a', ctrlKey: true })
  expect(onSelectionChange).toHaveBeenLastCalledWith([4, 5])
})

const dropOn = (from: RegExp, to: RegExp) => {
  const transfer = dataTransfer()
  fireEvent.dragStart(rowNamed(from), { dataTransfer: transfer })
  const taken = !fireEvent.dragOver(rowNamed(to), { dataTransfer: transfer })
  fireEvent.drop(rowNamed(to), { dataTransfer: transfer })
  return taken
}

test('a recording drops on a folder; the row is not left pale, though it gets no dragend', () => {
  const onMoveToFolder = vi.fn()
  render(<Sidebar sections={withFolders(false)} onMoveToFolder={onMoveToFolder} />)
  const before = rowNamed(/Old notes/).className
  expect(dropOn(/Old notes/, /^Acme/)).toBe(true)
  expect(onMoveToFolder).toHaveBeenCalledExactlyOnceWith([4], 7)
  expect(rowNamed(/Old notes/).className).toBe(before)
})

test('all those selected go with the one dragged; one outside the selection goes alone', () => {
  const onMoveToFolder = vi.fn()
  render(<Sidebar sections={withFolders(true)} onSelectionChange={vi.fn()} selectedIds={[1, 4]} onMoveToFolder={onMoveToFolder} />)
  dropOn(/Old notes/, /^Hiring/)
  expect(onMoveToFolder).toHaveBeenLastCalledWith([1, 4], 8)
  dropOn(/Older notes/, /^Hiring/)
  expect(onMoveToFolder).toHaveBeenLastCalledWith([5], 8)
})

test('a folder takes neither its own recording nor files from outside', () => {
  const onMoveToFolder = vi.fn()
  render(<Sidebar sections={withFolders(true)} onMoveToFolder={onMoveToFolder} />)
  expect(dropOn(/Kick-off/, /^Acme/)).toBe(false)
  expect(fireEvent.dragOver(rowNamed(/^Acme/), { dataTransfer: dataTransfer(true) })).toBe(true)
  expect(onMoveToFolder).not.toHaveBeenCalled()
})

test('a recording of a folder still merges with another', () => {
  const onMerge = vi.fn()
  render(<Sidebar sections={withFolders(true)} onMoveToFolder={vi.fn()} onMerge={onMerge} />)
  dropOn(/Kick-off/, /Customer call/)
  expect(onMerge).toHaveBeenCalledExactlyOnceWith(1, 2)
})

// A drag onto an element 40 high, dropped at y: whether it is taken, and the sections lit.
const dragOnto = (from: RegExp, target: HTMLElement, y: number) => {
  const transfer = dataTransfer()
  fireEvent.dragStart(rowNamed(from), { dataTransfer: transfer })
  const taken = !dragAt('dragOver', standing(target), transfer, y)
  const lit = Array.from(document.querySelectorAll('section[data-drop]')).map(section => section.getAttribute('aria-label'))
  dragAt('drop', target, transfer, y)
  fireEvent.dragEnd(rowNamed(from), { dataTransfer: transfer })
  return { taken, lit }
}

test('recordings of a folder change places, with the mouse by the edges of a row and with Alt and an arrow', async () => {
  const [onMove, onMerge] = [vi.fn(), vi.fn()]
  render(<Sidebar sections={withFolders(true)} onMove={onMove} onMerge={onMerge} onMoveToFolder={vi.fn()} />)
  dragOnto(/Kick-off/, rowNamed(/Customer call/), 38)
  expect(onMove).toHaveBeenLastCalledWith(1, 2, 'after')
  rowNamed(/Customer call/).focus()
  await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}')
  expect(onMove).toHaveBeenLastCalledWith(2, 1, 'before')
  expect(onMerge).not.toHaveBeenCalled()
  dragOnto(/Kick-off/, rowNamed(/Customer call/), 20)
  expect(onMerge).toHaveBeenCalledExactlyOnceWith(1, 2)
  expect(onMove).toHaveBeenCalledTimes(2)
})

describe('into an unfolded folder, among its recordings', () => {
  const setup = (props: Partial<Parameters<typeof Sidebar>[0]> = {}) => {
    const [onMoveToFolder, onMerge, onMove] = [vi.fn(), vi.fn(), vi.fn()]
    const [folders, earlier] = withFolders(true)
    const sections = [{ title: 'Pinned', reorderable: true, rows: [recording(9, 'Pinned one')] }, { ...folders, rows: [folders.rows[0], folder(8, 'Hiring', true, [])] }, { ...earlier, byDate: true }]
    render(<Sidebar sections={sections} onMerge={onMerge} onMove={onMove} onMoveToFolder={onMoveToFolder} onMoveOut={vi.fn()} {...props} />)
    return { onMoveToFolder, onMerge, onMove }
  }

  test('by the edge of a row it goes there, with a line; on the middle it merges', () => {
    const { onMoveToFolder, onMerge, onMove } = setup()
    dragOnto(/Old notes/, rowNamed(/Customer call/), 2)
    expect(onMoveToFolder).toHaveBeenLastCalledWith([4], 7, { targetId: 2, place: 'before' })
    dragOnto(/Old notes/, rowNamed(/Customer call/), 38)
    expect(onMoveToFolder).toHaveBeenLastCalledWith([4], 7, { targetId: 2, place: 'after' })
    expect(onMerge).not.toHaveBeenCalled()
    dragOnto(/Old notes/, rowNamed(/Customer call/), 20)
    expect(onMerge).toHaveBeenCalledExactlyOnceWith(4, 2)
    expect(onMoveToFolder).toHaveBeenCalledTimes(2)
    expect(onMove).not.toHaveBeenCalled()
  })

  test('all those selected go there', () => {
    const { onMoveToFolder } = setup({ selectedIds: [4, 5], onSelectionChange: vi.fn() })
    dragOnto(/Older notes/, rowNamed(/Kick-off/), 2)
    expect(onMoveToFolder).toHaveBeenCalledExactlyOnceWith([4, 5], 7, { targetId: 1, place: 'before' })
  })

  test('beside the rows, and in an empty folder, it goes into the folder', () => {
    const { onMoveToFolder } = setup()
    expect(dragOnto(/Old notes/, screen.getByRole('list', { name: 'Acme' }), 20).taken).toBe(true)
    expect(onMoveToFolder).toHaveBeenLastCalledWith([4], 7)
    expect(dragOnto(/Old notes/, screen.getByText('Empty'), 20).taken).toBe(true)
    expect(onMoveToFolder).toHaveBeenLastCalledWith([4], 8)
  })

  test('a pinned one goes into the folder without a place: it stays in Pinned', () => {
    const { onMoveToFolder } = setup()
    expect(dragOnto(/Pinned one/, rowNamed(/Customer call/), 2).taken).toBe(true)
    expect(onMoveToFolder).toHaveBeenCalledExactlyOnceWith([9], 7)
  })
})

describe('out of a folder', () => {
  const setup = (props: Partial<Parameters<typeof Sidebar>[0]> = {}) => {
    const [onMoveOut, onMerge] = [vi.fn(), vi.fn()]
    const [folders, earlier] = withFolders(true, [1, 2].map(id => ({ ...inFolder(id, id === 1 ? 'Kick-off' : 'Customer call', 7), dateSection: 'Earlier' })))
    const pinned = { title: 'Pinned', rows: [{ ...inFolder(9, 'Pinned one', 7), dateSection: 'Earlier' }] }
    const week = { title: 'This week', byDate: true, rows: [recording(6, 'New notes')] }
    render(<Sidebar sections={[pinned, folders, week, { ...earlier, byDate: true }]} onMerge={onMerge} onMoveToFolder={vi.fn()} onMoveOut={onMoveOut} {...props} />)
    return { onMoveOut, onMerge }
  }
  const region = (name: string) => screen.getByRole('region', { name })

  test('a recording dropped on a header, by the edge of a row or below the list leaves; the section it goes to is lit', () => {
    const { onMoveOut, onMerge } = setup()
    const below = region('Earlier').parentElement!
    for (const [target, y] of [[within(region('This week')).getByText('This week'), 20], [rowNamed(/New notes/), 2], [rowNamed(/Old notes/), 38], [below, 20]] as const) {
      expect(dragOnto(/Kick-off/, target, y)).toEqual({ taken: true, lit: ['Earlier'] })
      expect(onMoveOut).toHaveBeenLastCalledWith([1])
    }
    expect(onMoveOut).toHaveBeenCalledTimes(4)
    expect(onMerge).not.toHaveBeenCalled()
    expect(document.querySelector('section[data-drop]')).toBeNull()
  })

  test('the ring stays on that section all the way over the rows, the middle of one too: none merges', () => {
    const { onMoveOut, onMerge } = setup()
    const transfer = dataTransfer()
    fireEvent.dragStart(rowNamed(/Kick-off/), { dataTransfer: transfer })
    const ringed = () => Array.from(document.querySelectorAll('section[data-drop], [data-place]')).map(element => element.getAttribute('aria-label') ?? 'a row')
    for (const row of [/New notes/, /Old notes/, /Older notes/]) {
      for (const y of [2, 20, 38]) {
        fireEvent.dragEnter(rowNamed(row), { dataTransfer: transfer })
        dragAt('dragOver', standing(rowNamed(row)), transfer, y)
        expect(ringed()).toEqual(['Earlier'])
      }
    }
    dragAt('drop', rowNamed(/Older notes/), transfer, 20)
    expect(onMoveOut).toHaveBeenCalledExactlyOnceWith([1])
    expect(onMerge).not.toHaveBeenCalled()
  })

  test('all those selected in folders go with it, not those outside', () => {
    const { onMoveOut } = setup({ selectedIds: [9, 1, 2, 4], onSelectionChange: vi.fn() })
    dragOnto(/Kick-off/, region('Earlier'), 0)
    expect(onMoveOut).toHaveBeenCalledExactlyOnceWith([1, 2])
  })

  test('Folders and Pinned take none, nor does a recording from outside a folder leave one', () => {
    const { onMoveOut } = setup()
    expect(dragOnto(/Kick-off/, within(region('Folders')).getByText('Folders'), 20).taken).toBe(false)
    expect(dragOnto(/Kick-off/, region('Pinned'), 20).taken).toBe(false)
    expect(dragOnto(/Pinned one/, region('Earlier'), 0).taken).toBe(false)
    expect(dragOnto(/New notes/, region('Earlier'), 0).taken).toBe(false)
    expect(onMoveOut).not.toHaveBeenCalled()
  })
})

test('a folded folder with the open recording, or with the job over it, is lit', () => {
  const litClass = (ui: ReactElement) => {
    const { unmount } = render(ui)
    const name = rowNamed(/^Acme/).className
    unmount()
    return name
  }
  const plain = litClass(<Sidebar sections={withFolders(false)} currentId={4} />)
  const lit = litClass(<Sidebar sections={withFolders(false)} currentId={2} />)
  expect(lit).not.toBe(plain)
  const jobs: SidebarSection[] = [{ title: 'Folders', rows: [folder(7, 'Acme', false, [slot('j', 'Job')])] }]
  expect(litClass(<Sidebar sections={jobs} currentId={4} currentSlotKey="j" />)).toBe(lit)
})

test('a recording put into an unfolded folder flies there; into a folded one it leaves', () => {
  const restore = withLayout()
  const acme = [inFolder(1, 'Kick-off', 7), inFolder(2, 'Customer call', 7)]
  const { rerender, unmount } = render(<Sidebar sections={withFolders(true)} />)
  rerender(<Sidebar sections={withFolders(true, [...acme, inFolder(4, 'Old notes', 7)], [recording(5, 'Older notes')])} />)
  expect(flying()).toContain('rec:4 fly raised')
  unmount()
  const folded = render(<Sidebar sections={withFolders(false)} />)
  folded.rerender(<Sidebar sections={withFolders(false, [...acme, inFolder(4, 'Old notes', 7)], [recording(5, 'Older notes')])} />)
  expect(flying()).toEqual(['rec:5 fly'])
  restore()
})
