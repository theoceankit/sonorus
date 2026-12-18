import type { Meta, StoryObj } from '@storybook/react-vite'
import { Sentence } from '../Sentence/Sentence'
import { Paragraph } from './Paragraph'
import styles from './Paragraph.stories.module.css'

const SENTENCES = [
  'Okay, let us get started.',
  'The main topic today is the release we shipped on Friday.',
  'Right.',
  'The queue work landed, and so far nobody has reported a crash.',
]

const sentences = (texts: readonly string[], playing = -1) => texts.flatMap((text, i) => [
  ...(i > 0 ? [' '] : []),
  <Sentence key={text} text={text} color={1} playing={i === playing} />,
])

const meta: Meta<typeof Paragraph> = {
  component: Paragraph,
  decorators: [Story => <div className={styles.column}><Story /></div>],
}
export default meta

type Story = StoryObj<typeof Paragraph>

export const Default: Story = { render: () => <Paragraph>{sentences(SENTENCES)}</Paragraph> }
export const OneSentence: Story = { render: () => <Paragraph>{sentences(SENTENCES.slice(0, 1))}</Paragraph> }
// Paragraphs of one turn, apart by less than turns are.
export const TwoParagraphs: Story = {
  render: () => (
    <>
      <Paragraph>{sentences(SENTENCES)}</Paragraph>
      <Paragraph>{sentences(SENTENCES.slice(1, 3), 1)}</Paragraph>
    </>
  ),
}
export const LongWord: Story = { render: () => <Paragraph>{sentences([`A word that does not fit ${'x'.repeat(200)}`, 'Then more.'])}</Paragraph> }
