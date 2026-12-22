import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cx } from '../../styles/cx'
import { Icon } from '../Icon/Icon'
import { TitleField } from '../TitleField/TitleField'
import { Tooltip } from '../Tooltip/Tooltip'
import styles from './FolderRow.module.css'

interface FolderRowProps extends Omit<ComponentPropsWithRef<'button'>, 'name' | 'children'> {
  name: string
  // The recordings it shows; the number stands on a folded folder.
  count: number
  // Unfolded: its recordings are listed under it.
  expanded: boolean
  // A recording in it was not opened yet: a folded folder has the dot of a new recording.
  hasNew?: boolean
  // The open recording is in it: a folded folder is lit, as that row would be.
  current?: boolean
  // A menu of the row is open: it looks as under the pointer.
  menuOpen?: boolean
  // A recording dragged over it goes into it: a ring around the row shows that.
  drop?: boolean
  // A field with the name stands in place of the button.
  renaming?: boolean
  // What was typed, or null when the edit was cancelled. Checking it is up to the caller.
  onRenameDone?: (next: string | null) => void
}

// A folder of recordings in the sidebar; a click folds or unfolds it.
export function FolderRow({ name, count, expanded, hasNew, current, menuOpen, drop, renaming, onRenameDone, type = 'button', className, ...props }: FolderRowProps) {
  const lit = current && !expanded
  const content = (label: ReactNode) => (
    <>
      <span className={styles.chevron} data-folded={!expanded || undefined}><Icon name="chevron-down" size={12} /></span>
      <Icon name="folder" className={styles.icon} />
      {label}
      {!expanded && hasNew && <span role="img" aria-label="New" className={styles.dot} />}
      {!expanded && <span className={styles.count}>{count}</span>}
    </>
  )
  // A field cannot stand inside a button, so the row is a box while it is there.
  if (renaming) {
    return (
      <div className={cx(styles.folderRow, styles.renaming, lit && styles.current, className)}>
        {content(<TitleField title={name} label="Folder name" className={styles.input} onDone={next => onRenameDone?.(next)} />)}
      </div>
    )
  }
  return (
    <Tooltip text={name} whenCut>
      <button type={type} aria-expanded={expanded} className={cx(styles.folderRow, lit && styles.current, menuOpen && styles.menuOpen, className)} {...props}>
        {content(<span className={styles.name}>{name}</span>)}
        {drop && <span className={styles.dropInto} aria-hidden />}
      </button>
    </Tooltip>
  )
}
