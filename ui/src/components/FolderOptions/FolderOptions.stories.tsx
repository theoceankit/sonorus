import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button } from '../Button/Button'
import { Menu } from '../Menu/Menu'
import { FolderOptions, type Folder } from './FolderOptions'

const FOLDERS: Folder[] = ['Acme', 'Hiring', 'Interviews', 'Product team'].map((name, index) => ({ id: index + 1, name }))

const meta: Meta<typeof FolderOptions> = {
  component: FolderOptions,
  args: { folders: FOLDERS, folderId: 4, onSelect: () => {}, onNewFolder: () => {} },
  render: args => <Menu defaultOpen trigger={<Button variant="secondary">Folder</Button>}><FolderOptions {...args} /></Menu>,
}
export default meta

type Story = StoryObj<typeof FolderOptions>

export const InFolder: Story = {}
export const NoFolder: Story = { args: { folderId: null } }
// Several recordings from different folders: none is checked.
export const DifferentFolders: Story = { args: { folderId: undefined } }
export const NoFoldersYet: Story = { args: { folders: [], folderId: null } }
export const ManyFolders: Story = {
  args: {
    folderId: 3,
    folders: [...Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `Project ${i + 1}` })), { id: 21, name: 'A name long enough that it has to be cut in the menu' }],
  },
}
