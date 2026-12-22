import type { Meta, StoryObj } from '@storybook/react-vite'
import { StateMatrix } from '../../foundations/StateMatrix'
import { Stack } from '../Stack/Stack'
import { FolderRow } from './FolderRow'
import styles from './FolderRow.stories.module.css'

const meta: Meta<typeof FolderRow> = {
  component: FolderRow,
  args: { name: 'Product team', count: 4, expanded: false },
  decorators: [Story => <div className={styles.column}><Story /></div>],
}
export default meta

type Story = StoryObj<typeof FolderRow>

const STATES = ['Default', 'Hover', 'Focus'] as const

const row = (label: string, props: { expanded?: boolean; hasNew?: boolean; current?: boolean; menuOpen?: boolean; drop?: boolean }) => ({
  label,
  render: () => <div className={styles.column}><FolderRow name="Product team" count={4} expanded={false} {...props} /></div>,
})

export const Matrix: Story = {
  decorators: [Story => <Story />],
  render: () => (
    <StateMatrix
      states={STATES}
      rows={[
        row('Folded', {}),
        row('Folded, a new recording', { hasNew: true }),
        row('Folded, holds the open one', { current: true }),
        row('Unfolded', { expanded: true }),
        row('Menu open', { menuOpen: true }),
        row('Drop into', { drop: true }),
        row('Drop into, unfolded', { drop: true, expanded: true }),
      ]}
    />
  ),
}

export const Example: Story = {}

export const Contents: Story = {
  render: () => (
    <Stack gap="half" align="stretch">
      <FolderRow name="Empty" count={0} expanded={false} />
      <FolderRow name="Many recordings" count={128} expanded={false} hasNew />
      <FolderRow name="A name long enough that it has to be cut at the end of the row" count={12} expanded={false} hasNew />
    </Stack>
  ),
}

// Renamed from its menu: Enter or leaving the field saves, Escape cancels.
export const Renaming: Story = { args: { renaming: true } }
