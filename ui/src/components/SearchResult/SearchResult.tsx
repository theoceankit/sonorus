import { Children, useId, type ComponentPropsWithRef, type ReactNode } from 'react'
import { cx } from '../../styles/cx'
import { Badge } from '../Badge/Badge'
import { Icon } from '../Icon/Icon'
import type { ArrowRowSlot } from '../Tooltip/arrow-row'
import { Tooltip } from '../Tooltip/Tooltip'
import styles from './SearchResult.module.css'

type SearchResultProps = Omit<ComponentPropsWithRef<'div'>, 'title'> & {
  title: string
  date: string
  duration: string
  // The name of the folder it is in.
  folder?: string
  // All the matches in the recording; the hits shown are the first of them.
  hitCount: number
  // The SearchHit rows. Without them the recording is an option of the results itself,
  // as a search by filters alone shows it.
  children?: ReactNode
  // Under the arrow keys or the pointer, as an option.
  active?: boolean
  // For the list: the cut title shown as the arrow keys reach the recording as an option.
  nameTooltip?: ArrowRowSlot
}

// One recording in the results of a search: its title, date and length over the
// first matches in it, title first, then the transcript, then the note. With no
// matches, as found by filters alone, it is one row to open.
export function SearchResult({ title, date, duration, folder, hitCount, children, active, nameTooltip, className, ...props }: SearchResultProps) {
  const titleId = useId()
  const shown = Children.toArray(children).length
  const more = hitCount - shown
  const inFolder = folder && <Tooltip text={folder} whenCut><span className={styles.folder}><Icon name="folder" size={12} className={styles.folderIcon} /><span className={styles.folderName}>{folder}</span></span></Tooltip>
  if (shown === 0 && hitCount === 0) {
    return (
      <div role="option" aria-selected={active ?? false} className={cx(styles.header, styles.option, active && styles.active, className)} {...props}>
        <Tooltip text={title} whenCut {...nameTooltip}><span className={styles.title}>{title}</span></Tooltip>
        <span className={styles.spacer} />
        {inFolder}
        <span className={styles.meta}>{date}</span>
        <span className={styles.meta}>{duration}</span>
      </div>
    )
  }
  return (
    <div role="group" aria-labelledby={titleId} className={cx(styles.searchResult, className)} {...props}>
      <div className={styles.header}>
        <Tooltip text={title} whenCut><span id={titleId} className={styles.title}>{title}</span></Tooltip>
        <Badge variant="count" aria-label={`${hitCount} ${hitCount === 1 ? 'match' : 'matches'}`}>{hitCount}</Badge>
        <span className={styles.spacer} />
        {inFolder}
        <span className={styles.meta}>{date}</span>
        <span className={styles.meta}>{duration}</span>
      </div>
      {children}
      {more > 0 && <span className={styles.more}>{more} more {more === 1 ? 'match' : 'matches'} in this recording</span>}
    </div>
  )
}
