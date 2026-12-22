import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { FolderRow } from './FolderRow'

const setup = (props: Partial<Parameters<typeof FolderRow>[0]> = {}) =>
  render(<OverlayProvider><FolderRow name="Acme" count={3} expanded={false} {...props} /></OverlayProvider>)

test('folded, it has the number of its recordings and the dot of a new one', () => {
  setup({ hasNew: true })
  const row = screen.getByRole('button', { name: /Acme/ })
  expect(row.getAttribute('aria-expanded')).toBe('false')
  expect(row.textContent).toBe('Acme3')
  expect(screen.getByRole('img', { name: 'New' })).toBeTruthy()
})

test('unfolded, its recordings say both themselves', () => {
  setup({ hasNew: true, expanded: true })
  expect(screen.getByRole('button', { name: 'Acme' }).textContent).toBe('Acme')
  expect(screen.queryByRole('img', { name: 'New' })).toBeNull()
})

test('being renamed, it is a field that reports what was typed', async () => {
  const onRenameDone = vi.fn()
  setup({ renaming: true, onRenameDone })
  const field = screen.getByRole('textbox', { name: 'Folder name' })
  await userEvent.clear(field)
  await userEvent.type(field, 'Acme Inc{Enter}')
  expect(onRenameDone).toHaveBeenCalledExactlyOnceWith('Acme Inc')
})
