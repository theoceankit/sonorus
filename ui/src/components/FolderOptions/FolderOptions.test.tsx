import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { OverlayProvider } from '../../OverlayProvider'
import { Menu } from '../Menu/Menu'
import { FolderOptions } from './FolderOptions'

const FOLDERS = [{ id: 1, name: 'Acme' }, { id: 2, name: 'Hiring' }]

const setup = async (folderId: number | null | undefined, folders = FOLDERS) => {
  const onSelect = vi.fn()
  const onNewFolder = vi.fn()
  render(
    <OverlayProvider>
      <Menu trigger={<button type="button">Open</button>}>
        <FolderOptions folders={folders} folderId={folderId} onSelect={onSelect} onNewFolder={onNewFolder} />
      </Menu>
    </OverlayProvider>,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Open' }))
  return { onSelect, onNewFolder }
}
const checked = () => screen.queryAllByRole('menuitemradio', { checked: true }).map(item => item.textContent)

test('marks the folder it is in; another is chosen by its id', async () => {
  const { onSelect } = await setup(1)
  expect(checked()).toEqual(['Acme'])
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'Hiring' }))
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(2)
})

test('in no folder there is nothing to remove from', async () => {
  await setup(null)
  expect(checked()).toEqual([])
  expect(screen.queryByRole('menuitem', { name: 'Remove from folder' })).toBeNull()
})

test('in different folders none is marked, and all can be taken out', async () => {
  const { onSelect } = await setup(undefined)
  expect(checked()).toEqual([])
  await userEvent.click(screen.getByRole('menuitem', { name: 'Remove from folder' }))
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(null)
})

test('without folders there is New folder alone', async () => {
  const { onNewFolder } = await setup(null, [])
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['New folder'])
  await userEvent.click(screen.getByRole('menuitem', { name: 'New folder' }))
  expect(onNewFolder).toHaveBeenCalledOnce()
})
