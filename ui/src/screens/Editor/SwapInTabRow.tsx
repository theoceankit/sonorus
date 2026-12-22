import { useContext } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from '../../components/IconButton/IconButton'
import { InspectorActions } from '../../components/Inspector/inspector-actions'
import { SWAP_LABEL } from '../../components/NotesPanel/swap'
import { Tooltip, TooltipGroup } from '../../components/Tooltip/Tooltip'

// Swap transcript and notes, in the row of the tabs of the right panel, as the note
// puts its buttons there in the Notes tab: over the transcript there, or over the page
// of a recording before it has one.
export function SwapInTabRow({ onSwap }: { onSwap?: () => void }) {
  const tabRow = useContext(InspectorActions)
  if (!tabRow || !onSwap) return null
  return createPortal(
    <TooltipGroup group={tabRow.tooltips}>
      <Tooltip text={SWAP_LABEL} placement="below">
        <IconButton icon="swap" size="small" label={SWAP_LABEL} onClick={onSwap} />
      </Tooltip>
    </TooltipGroup>,
    tabRow.element,
  )
}
