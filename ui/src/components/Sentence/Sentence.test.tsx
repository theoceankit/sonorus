import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { Paragraph } from '../Paragraph/Paragraph'
import { Sentence } from './Sentence'

const TEXT = 'Retry for failed jobs works too.'

const setup = (props: Partial<Parameters<typeof Sentence>[0]> = {}) => {
  const handlers = { onSave: vi.fn(), onCancel: vi.fn(), onEdit: vi.fn(), onPlay: vi.fn(), onCopy: vi.fn(), onDelete: vi.fn(), onChangeSpeaker: vi.fn() }
  render(<OverlayProvider><Paragraph><Sentence text={TEXT} color={1} {...handlers} {...props} /></Paragraph></OverlayProvider>)
  return handlers
}

const bar = () => screen.queryByRole('toolbar', { name: 'Sentence' })
const sentence = () => document.querySelector<HTMLElement>('[data-nav]')!

test('shows the text and no bar until the pointer comes', async () => {
  setup()
  expect(screen.getByText(TEXT)).toBeTruthy()
  expect(bar()).toBeNull()
  await userEvent.hover(screen.getByText(TEXT))
  expect(bar()).toBeTruthy()
  await userEvent.unhover(screen.getByText(TEXT))
  expect(bar()).toBeNull()
})

test.each(['Play', 'Edit', 'Copy', 'More'])('%s names itself in a tooltip', async name => {
  setup({ showActions: true })
  await userEvent.hover(screen.getByRole('button', { name }))
  expect((await screen.findByRole('tooltip')).textContent).toContain(name)
})

test('the bar has Play, Edit, Copy and More', async () => {
  const { onPlay, onEdit, onCopy } = setup({ showActions: true })
  await userEvent.click(screen.getByRole('button', { name: 'Play' }))
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }))
  await userEvent.click(screen.getByRole('button', { name: 'Copy' }))
  expect(onPlay).toHaveBeenCalledOnce()
  expect(onEdit).toHaveBeenCalledOnce()
  expect(onCopy).toHaveBeenCalledOnce()
})

test('More offers Change speaker, which says where to open, and Delete', async () => {
  const { onChangeSpeaker, onDelete } = setup({ showActions: true })
  const more = screen.getByRole('button', { name: 'More' })
  await userEvent.click(more)
  await userEvent.click(screen.getByRole('menuitem', { name: 'Change speaker' }))
  expect(onChangeSpeaker).toHaveBeenCalledWith(more)
  await userEvent.click(more)
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
  expect(onDelete).toHaveBeenCalledOnce()
})

test('the bar stays while its menu is open, even after the pointer left', async () => {
  setup()
  await userEvent.hover(screen.getByText(TEXT))
  await userEvent.click(screen.getByRole('button', { name: 'More' }))
  fireEvent.pointerLeave(sentence())
  expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy()
})

test('a double click on the text starts the edit', async () => {
  const { onEdit } = setup()
  await userEvent.dblClick(screen.getByText(TEXT))
  expect(onEdit).toHaveBeenCalledOnce()
})

test('playing tints the sentence in the colour of the speaker', () => {
  setup({ playing: true, color: 4 })
  expect(sentence().hasAttribute('data-playing')).toBe(true)
  expect(sentence().getAttribute('style')).toContain('--color-speaker-4-tint')
})

test('a sentence not playing has no tint', () => {
  setup({ color: 4 })
  expect(sentence().hasAttribute('data-playing')).toBe(false)
})

test('the sentence is a stop of the list, inline, with its text apart from its bar', async () => {
  setup()
  expect(sentence().tagName).toBe('SPAN')
  expect(sentence().tabIndex).toBe(-1)
  await userEvent.hover(screen.getByText(TEXT))
  expect(sentence().querySelector('[data-transcript-text]')!.textContent).toBe(TEXT)
  expect(sentence().contains(bar())).toBe(true)
  expect(sentence().hasAttribute('data-active')).toBe(true)
})

test('the bar stands on the first line of the sentence, at the end of the paragraph', async () => {
  setup()
  const paragraph = sentence().closest<HTMLElement>('[data-paragraph]')!
  paragraph.getBoundingClientRect = () => ({ top: 100 }) as DOMRect
  sentence().getClientRects = () => [{ top: 148 }] as unknown as DOMRectList
  await userEvent.hover(screen.getByText(TEXT))
  expect(bar()!.style.top).toBe('48px')
})

const field = () => screen.getByRole('textbox', { name: 'Sentence text' }) as HTMLTextAreaElement

test('editing: a focused field with the text of the sentence and the caret at the end, no bar', () => {
  setup({ editing: true, showActions: true })
  expect(document.activeElement).toBe(field())
  expect(field().value).toBe(TEXT)
  expect(field().selectionStart).toBe(TEXT.length)
  expect(bar()).toBeNull()
})

test('Ctrl+Enter and Save save the trimmed text, once', async () => {
  const { onSave, onCancel } = setup({ editing: true })
  await userEvent.clear(field())
  await userEvent.type(field(), '  New text  {Control>}{Enter}{/Control}')
  expect(onSave).toHaveBeenCalledExactlyOnceWith('New text')
  field().blur()
  expect(onSave).toHaveBeenCalledOnce()
  expect(onCancel).not.toHaveBeenCalled()
})

test('Save saves and does not go through the blur first', async () => {
  const { onSave } = setup({ editing: true })
  await userEvent.type(field(), ' more')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledExactlyOnceWith(`${TEXT} more`)
})

test('Esc and Cancel throw the edit away', async () => {
  const { onSave, onCancel } = setup({ editing: true })
  await userEvent.type(field(), ' more{Escape}')
  expect(onSave).not.toHaveBeenCalled()
  expect(onCancel).toHaveBeenCalledOnce()
})

test('Cancel with the mouse does not save through the blur', async () => {
  const { onSave, onCancel } = setup({ editing: true })
  await userEvent.type(field(), ' more')
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onSave).not.toHaveBeenCalled()
  expect(onCancel).toHaveBeenCalledOnce()
})

test('leaving the field saves', async () => {
  const { onSave } = setup({ editing: true })
  await userEvent.type(field(), ' more')
  await userEvent.click(document.body)
  expect(onSave).toHaveBeenCalledExactlyOnceWith(`${TEXT} more`)
})

test('Tab to the buttons stays in the edit', async () => {
  const { onSave, onCancel } = setup({ editing: true })
  await userEvent.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
  expect(onSave).not.toHaveBeenCalled()
  expect(onCancel).not.toHaveBeenCalled()
})

test.each([['empty', ''], ['blank', '   '], ['the same', TEXT]])('%s text saves nothing', async (_, typed) => {
  const { onSave, onCancel } = setup({ editing: true })
  await userEvent.clear(field())
  if (typed) await userEvent.type(field(), typed)
  await userEvent.keyboard('{Control>}{Enter}{/Control}')
  expect(onSave).not.toHaveBeenCalled()
  expect(onCancel).toHaveBeenCalledOnce()
})

test('read only: Play and Copy alone, and a double click edits nothing', async () => {
  const { onEdit } = setup({ showActions: true, onEdit: undefined, onDelete: undefined, onChangeSpeaker: undefined })
  expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
  await userEvent.dblClick(screen.getByText(TEXT))
  expect(onEdit).not.toHaveBeenCalled()
  expect(screen.queryByRole('textbox')).toBeNull()
})

describe('highlighted words', () => {
  const TEXT = 'We meet on Monday at ten.'

  test('are marks in the text, with the comment icon on the last piece of one with a comment', () => {
    const onMarkClick = vi.fn()
    render(<Sentence text={TEXT} color={1} marks={[{ id: 4, from: 8, to: 17, comment: true, last: true }]} openMark={4} onMarkClick={onMarkClick} />)
    const mark = document.querySelector('mark')!
    expect(mark.textContent).toBe('on Monday')
    expect(mark.dataset.highlightId).toBe('4')
    expect(mark.hasAttribute('data-open')).toBe(true)
    expect(document.querySelector('[data-transcript-text]')!.textContent).toBe(TEXT)
    expect(mark.querySelector('[aria-label="Comment"]')).toBeTruthy()
    fireEvent.click(mark)
    expect(onMarkClick).toHaveBeenCalledWith(4, mark)
  })

  test('a piece that goes on, or one without a comment, has no icon', () => {
    render(<Sentence text={TEXT} color={1} marks={[{ id: 1, from: 0, to: 2, comment: true, last: false }, { id: 2, from: 21, to: 25, comment: false, last: true }]} />)
    expect([...document.querySelectorAll('mark')].map(mark => mark.textContent)).toEqual(['We', 'ten.'])
    expect(document.querySelector('[aria-label="Comment"]')).toBeNull()
  })
})
