import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cx } from '../../styles/cx'
import { AvatarStack, type StackSpeaker } from '../AvatarStack/AvatarStack'
import { TitleField } from '../TitleField/TitleField'
import { Tooltip } from '../Tooltip/Tooltip'
import styles from './RecordingRow.module.css'

interface RecordingRowProps extends Omit<ComponentPropsWithRef<'button'>, 'title' | 'children'> {
  title: string
  speakers?: StackSpeaker[]
  // Not opened yet.
  isNew?: boolean
  // The recording open in the editor.
  current?: boolean
  // Among the rows selected in the list; the open one is, unless the user took it out.
  selected?: boolean
  // A menu of the row is open: it looks as under the pointer.
  menuOpen?: boolean
  // A field with the title stands in place of the button; the dot and the avatars stay.
  renaming?: boolean
  // What was typed, or null when the edit was cancelled. Checking it is up to the caller.
  onRenameDone?: (next: string | null) => void
  // A row dragged over this one lands before or after it, where a line shows, or onto
  // it, to be merged with it: a ring around the row shows that.
  drop?: 'before' | 'after' | 'onto' | null
  // The row being dragged: paler while it is.
  dragging?: boolean
  // In a folder of the sidebar: set in, so its title stands under the folder's name.
  inFolder?: boolean
  // Being merged with another recording: it says so in place of the avatars.
  merging?: boolean
}

const MAX_AVATARS = 3

export function RecordingRow({ title, speakers = [], isNew, current, selected, menuOpen, renaming, onRenameDone, drop, dragging, merging, inFolder, type = 'button', className, ...props }: RecordingRowProps) {
  const content = (title: ReactNode) => (
    <>
      <span className={styles.status}>
        {isNew && <span role="img" aria-label="New" className={styles.dot} />}
      </span>
      {title}
      {merging
        ? <span className={styles.merging}>Merging…</span>
        : speakers.length > 0 && <AvatarStack speakers={speakers.slice(0, MAX_AVATARS)} size="small" className={styles.speakers} />}
    </>
  )
  // A field cannot stand inside a button, so the row is a box while it is there.
  if (renaming) {
    return (
      <div className={cx(styles.recordingRow, styles.renaming, inFolder && styles.inFolder, current && styles.current, selected && styles.selected, className)}>
        {content(<TitleField title={title} label="Recording title" className={styles.input} onDone={next => onRenameDone?.(next)} />)}
      </div>
    )
  }
  // A title cut to fit shows whole in a tooltip.
  return (
    <Tooltip text={title} whenCut>
      <button
        type={type}
        aria-current={current ? 'true' : undefined}
        aria-pressed={selected === undefined ? undefined : selected}
        className={cx(styles.recordingRow, inFolder && styles.inFolder, current && styles.current, selected && styles.selected, menuOpen && styles.menuOpen, dragging && styles.dragging, className)}
        {...props}
      >
        {content(<span className={styles.title}>{title}</span>)}
        {drop && <span className={drop === 'onto' ? styles.dropOnto : styles.dropLine} data-place={drop} aria-hidden />}
      </button>
    </Tooltip>
  )
}
