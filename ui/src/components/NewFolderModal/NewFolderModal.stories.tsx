import type { Meta, StoryObj } from '@storybook/react-vite'
import { NewFolderModal } from './NewFolderModal'

const meta: Meta<typeof NewFolderModal> = {
  component: NewFolderModal,
  args: { preview: true, isNameTaken: name => name.toLowerCase() === 'product team', onCreate: () => {}, onClose: () => {} },
}
export default meta

type Story = StoryObj<typeof NewFolderModal>

// From the plus of Folders in the sidebar.
export const Empty: Story = {}
export const Filled: Story = { args: { initialName: 'Acme' } }
export const NameTaken: Story = { args: { initialName: 'product team' } }
// From Move to folder: the recordings go into it.
export const MovingOne: Story = { args: { initialName: 'Acme', moving: 1 } }
export const MovingSeveral: Story = { args: { initialName: 'Acme', moving: 3 } }
