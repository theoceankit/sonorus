import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isCut } from './Tooltip'

export interface ArrowRowSlot {
  ref?: (node: HTMLElement | null) => void
  open?: boolean
}

// A list whose focus stays in a field, as the speakers of @ or the results of a search,
// marks its active row instead of focusing it, so no focus shows the cut name of the row
// the arrow keys reach. This shows it at once, as focus would: the first name cut of the
// active row, in the order of the slots, while the arrow keys moved the highlight. The
// row the list opens with, or one the pointer highlights, waits for the pointer as before.
export function useArrowRowTooltip(activeKey: unknown) {
  const [byArrows, setByArrows] = useState(false)
  const [shown, setShown] = useState<number | null>(null)
  const nodes = useRef(new Map<number, HTMLElement>())
  const refs = useRef(new Map<number, (node: HTMLElement | null) => void>())

  useEffect(() => {
    let at: { x: number; y: number } | null = null
    // Any other key, as one typed, takes the highlight from the arrow keys.
    const keyDown = (event: KeyboardEvent) => setByArrows(event.key === 'ArrowDown' || event.key === 'ArrowUp')
    // Chromium sends a move under a pointer standing still when the list scrolls under it.
    const pointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      if (!at || at.x !== event.clientX || at.y !== event.clientY) setByArrows(false)
      at = { x: event.clientX, y: event.clientY }
    }
    window.addEventListener('keydown', keyDown, true)
    window.addEventListener('pointermove', pointerMove, true)
    return () => {
      window.removeEventListener('keydown', keyDown, true)
      window.removeEventListener('pointermove', pointerMove, true)
    }
  }, [])

  useLayoutEffect(() => {
    const cut = byArrows ? [...nodes.current].sort(([a], [b]) => a - b).find(([, node]) => isCut(node)) : undefined
    setShown(cut ? cut[0] : null)
  }, [byArrows, activeKey])

  const refOf = useCallback((priority: number) => {
    let ref = refs.current.get(priority)
    if (!ref) {
      ref = node => {
        if (node) nodes.current.set(priority, node)
        else nodes.current.delete(priority)
      }
      refs.current.set(priority, ref)
    }
    return ref
  }, [])

  // The props of a Tooltip whenCut in a row: priority orders the names of one row.
  const slot = (active: boolean, priority = 0): ArrowRowSlot =>
    active ? { ref: refOf(priority), open: shown === priority ? true : undefined } : {}

  return { slot }
}
