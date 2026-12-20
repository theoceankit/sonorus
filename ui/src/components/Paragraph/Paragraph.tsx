import type { ComponentPropsWithRef } from 'react'
import { cx } from '../../styles/cx'
import styles from './Paragraph.module.css'

// A paragraph of a turn: its sentences (Sentence) in a line, apart by a space, with
// the column of the turn's avatar before them. The bar of a sentence's actions stands
// in it, at its end.
export function Paragraph({ className, children, ...props }: ComponentPropsWithRef<'div'>) {
  return (
    <div className={cx(styles.paragraph, className)} data-paragraph="" {...props}>
      <span className={styles.gutter} />
      <div className={styles.text}>{children}</div>
    </div>
  )
}
