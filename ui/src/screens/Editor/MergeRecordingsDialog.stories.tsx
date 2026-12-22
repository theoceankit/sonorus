import type { Meta, StoryObj } from '@storybook/react-vite'
import { MergeRecordingsDialog } from './MergeRecordingsDialog'

const noop = () => {}

const meta: Meta<typeof MergeRecordingsDialog> = {
  title: 'Screens/Editor/Merge recordings',
  component: MergeRecordingsDialog,
  args: {
    open: true,
    recordings: [{ id: 1, title: 'Planning call' }, { id: 2, title: 'Planning call, after the break' }],
    onMerge: noop,
    onClose: noop,
    onExited: noop,
  },
}
export default meta

type Story = StoryObj<typeof MergeRecordingsDialog>

// After a drop of one recording on another, or Merge recordings in the menu of two.
export const TwoRecordings: Story = {}

export const LongTitles: Story = {
  args: {
    recordings: [
      { id: 1, title: 'Quarterly planning with the design and research teams, first half' },
      { id: 2, title: 'Quarterly planning with the design and research teams, second half' },
    ],
  },
}
