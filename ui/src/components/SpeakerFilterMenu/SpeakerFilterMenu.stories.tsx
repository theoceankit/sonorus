import type { Meta, StoryObj } from '@storybook/react-vite'
import { SPEAKERS } from '../SearchPanel/search-stories-data'
import { SpeakerFilterMenu } from './SpeakerFilterMenu'

const meta: Meta<typeof SpeakerFilterMenu> = {
  component: SpeakerFilterMenu,
  args: { speakers: SPEAKERS, onSelect: () => {} },
}
export default meta

type Story = StoryObj<typeof SpeakerFilterMenu>

export const Default: Story = {}
export const Selected: Story = { args: { selectedId: 'lena' } }
// By a word of the name or by the handle.
export const Searching: Story = { args: { initialQuery: 'an' } }
export const ByHandle: Story = { args: { initialQuery: '@sofia' } }
export const NoMatch: Story = { args: { initialQuery: 'zed' } }
export const NoNamedSpeakers: Story = { args: { speakers: [] } }
// The arrow keys reach a speaker whose name is cut: it shows whole at once.
export const CutNameByArrowKeys: Story = {
  args: {
    speakers: [
      SPEAKERS[0],
      { id: 'long', name: 'Maximiliane Alexandra von Hohenberg-Schwarzenfels', handle: 'maximiliane.alexandra.hohenberg', color: 3 },
      ...SPEAKERS.slice(1),
    ],
  },
  play: async ({ canvasElement }) => {
    const field = await waitForField(canvasElement)
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  },
}

async function waitForField(canvas: HTMLElement): Promise<HTMLInputElement> {
  for (;;) {
    const field = canvas.querySelector<HTMLInputElement>('input[aria-label="Search speakers"]')
    if (field) return field
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}
