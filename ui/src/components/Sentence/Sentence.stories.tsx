import type { Meta, StoryObj } from '@storybook/react-vite'
import { StateMatrix } from '../../foundations/StateMatrix'
import { Paragraph } from '../Paragraph/Paragraph'
import { Sentence } from './Sentence'
import styles from './Sentence.stories.module.css'

const TEXT = 'Right. The queue work landed, and so far nobody has reported a crash.'
const BEFORE = 'Okay, let us get started with the release we shipped on Friday and what came of it.'
const AFTER = 'Retry for failed jobs works too, I checked it.'

// A sentence stands in a paragraph, between others: the bar of actions sits at the
// paragraph's end, on the sentence's first line.
const meta: Meta<typeof Sentence> = {
  component: Sentence,
  args: { text: TEXT, color: 1, onPlay: () => {}, onEdit: () => {}, onCopy: () => {}, onChangeSpeaker: () => {}, onDelete: () => {} },
  decorators: [Story => <div className={styles.column}><Paragraph>{BEFORE} <Story /> {AFTER}</Paragraph></div>],
}
export default meta

type Story = StoryObj<typeof Sentence>

// Editing has its own story: its field takes the focus and would scroll the matrix.
const STATES = ['Default', 'Hover', 'Playing', 'Located'] as const

export const Matrix: Story = {
  decorators: [Story => <div className={styles.matrix}><Story /></div>],
  render: () => (
    <StateMatrix
      wideCells
      states={STATES}
      rows={[{
        label: 'Sentence',
        render: state => (
          <Paragraph>
            {BEFORE}{' '}
            <Sentence
              text={TEXT}
              color={1}
              showActions={state === 'Hover'}
              playing={state === 'Playing'}
              {...(state === 'Located' && { 'data-located': '' })}
            />
          </Paragraph>
        ),
      }]}
    />
  ),
}

export const Default: Story = {}
export const WithActions: Story = { args: { showActions: true } }
export const Playing: Story = { args: { playing: true } }
export const PlayingUnknown: Story = { args: { playing: true, color: 6 } }
export const PlayingWithActions: Story = { args: { playing: true, showActions: true } }
// Where a search result led: marked for a moment.
export const Located: Story = { args: { 'data-located': '' } as Story['args'] }
export const Editing: Story = { args: { editing: true } }
export const WithoutChangeSpeaker: Story = { args: { showActions: true, onChangeSpeaker: undefined } }
// A recording in the transcription queue: it can be played and copied, not changed.
export const ReadOnly: Story = { args: { showActions: true, onEdit: undefined, onChangeSpeaker: undefined, onDelete: undefined } }
export const LongWord: Story = { args: { text: `A word that does not fit ${'x'.repeat(200)}` } }
// "The queue work landed" highlighted, and "nobody has reported a crash." with a comment.
const MARKS = [
  { id: 1, from: 7, to: 28, comment: false, last: true },
  { id: 2, from: 41, to: 70, comment: true, last: true },
]
export const Highlighted: Story = { args: { marks: MARKS } }
// The card of the second one is open.
export const HighlightOpen: Story = { args: { marks: MARKS, openMark: 2 } }
// A highlight that goes on into the next sentence: no icon here.
export const HighlightGoesOn: Story = { args: { marks: [{ id: 3, from: 41, to: 70, comment: true, last: false }] } }
// The first sentence of a paragraph: its bar stands on the paragraph's top edge.
export const FirstInParagraph: Story = {
  decorators: [Story => <div className={styles.column}><Paragraph><Story /> {AFTER}</Paragraph></div>],
  args: { showActions: true },
}
