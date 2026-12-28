import * as RadixTabs from '@radix-ui/react-tabs'
import type { ComponentPropsWithRef } from 'react'
import { cx } from '../../styles/cx'
import { Icon } from '../Icon/Icon'
import type { IconName } from '../Icon/icon-names'
import styles from './NavTab.module.css'

interface NavTabProps extends Omit<ComponentPropsWithRef<typeof RadixTabs.Trigger>, 'asChild'> {
  icon: IconName
  // While the sections are searched: how many matches this one has, shown at its end and
  // said in its name. Without any the row is dimmed, and still opens.
  matches?: number
}

// One section in the column of a vertical Tabs, as a row of the sidebar looks.
export function NavTab({ icon, matches, children, className, ...props }: NavTabProps) {
  return (
    <RadixTabs.Trigger
      className={cx(styles.navTab, className)}
      aria-label={matches && typeof children === 'string' ? `${children}, ${matches} ${matches === 1 ? 'match' : 'matches'}` : undefined}
      data-dimmed={matches === 0 || undefined}
      {...props}
    >
      <Icon name={icon} />
      <span className={styles.label}>{children}</span>
      {!!matches && <span className={styles.matches}>{matches}</span>}
    </RadixTabs.Trigger>
  )
}
