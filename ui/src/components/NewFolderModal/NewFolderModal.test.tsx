import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { NewFolderModal } from './NewFolderModal'

const setup = (props: Partial<Parameters<typeof NewFolderModal>[0]> = {}) => {
  const onCreate = vi.fn(props.onCreate ?? (() => {}))
  render(<OverlayProvider><NewFolderModal onClose={() => {}} {...props} onCreate={onCreate} /></OverlayProvider>)
  return onCreate
}
const field = () => screen.getByRole('textbox', { name: 'Name' })
const create = () => screen.getByRole('button', { name: 'Create' })

test('creates with the name trimmed, by Enter too; a blank one does nothing', async () => {
  const onCreate = setup()
  expect((create() as HTMLButtonElement).disabled).toBe(true)
  await userEvent.type(field(), '  {Enter}')
  expect(onCreate).not.toHaveBeenCalled()
  await userEvent.type(field(), 'Acme {Enter}')
  expect(onCreate).toHaveBeenCalledExactlyOnceWith('Acme')
})

test('a taken name says so and creates nothing', async () => {
  const onCreate = setup({ isNameTaken: name => name.toLowerCase() === 'acme' })
  await userEvent.type(field(), 'ACME{Enter}')
  expect(screen.getByText('There is already a folder named "ACME".')).toBeTruthy()
  expect(onCreate).not.toHaveBeenCalled()
})

test('a refusal shows until the name changes, and the name can be tried again', async () => {
  const onCreate = setup({ onCreate: () => Promise.reject(new Error('Server error 500')) })
  await userEvent.type(field(), 'Acme{Enter}')
  expect(await screen.findByText('Server error 500')).toBeTruthy()
  await userEvent.type(field(), '2')
  expect(screen.queryByText('Server error 500')).toBeNull()
  await userEvent.click(create())
  expect(onCreate).toHaveBeenLastCalledWith('Acme2')
})

test('says how many recordings go into it', () => {
  setup({ moving: 3 })
  expect(screen.getByText('3 recordings will be moved to it.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Create and move' })).toBeTruthy()
})
