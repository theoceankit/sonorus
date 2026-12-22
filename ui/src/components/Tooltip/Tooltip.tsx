import * as RadixTooltip from '@radix-ui/react-tooltip'
import {
  cloneElement, createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentPropsWithRef, type FocusEvent, type PointerEvent, type ReactElement, type Ref, type RefObject, type SyntheticEvent,
} from 'react'
import { cx } from '../../styles/cx'
import styles from './Tooltip.module.css'

export type TooltipPlacement = 'above' | 'below' | 'none'

interface Shown {
  owner: string
  element: HTMLElement
  plate: HTMLElement
  trigger: Element | null
  setOpen: (open: boolean) => void
}

export interface Group {
  id: string
  // The tooltip of the group last shown; it may be on its way out.
  last: { current: Shown | null }
  // One of the group is open: the next comes at once, however long it was shown.
  active: boolean
  setActive: (update: (owner: string | null) => string | null) => void
}

const GroupContext = createContext<Group | null>(null)

type GroupArea = ReactElement<{ onPointerLeave?: (event: PointerEvent<HTMLElement>) => void }>

// A group for more than one TooltipGroup: for a row with a part that comes in
// through a portal, which React keeps where the part was rendered.
export function useTooltipGroup(): Group {
  const id = useId()
  const last = useRef<Shown | null>(null)
  const [active, setActive] = useState<string | null>(null)
  return { id, last, active: active !== null, setActive }
}

// Neighbouring controls share one tooltip: moving from one to the next, it changes
// its text and width and points at the next one instead of going away and coming
// again. The child is the area of the group: the tooltip stays over the gaps
// between the controls and goes once the pointer leaves the area.
export function TooltipGroup({ children, group: shared }: { children: GroupArea; group?: Group }) {
  const own = useTooltipGroup()
  const group = shared ?? own
  const area = cloneElement(children, {
    'data-tooltip-group': group.id,
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      children.props.onPointerLeave?.(event)
      // For React it leaves one part of a shared group on the way to another.
      const to = event.relatedTarget
      if (to instanceof Element && to.closest(`[data-tooltip-group="${group.id}"]`)) return
      group.last.current?.setOpen(false)
    },
  } as object)
  return <GroupContext.Provider value={group}>{area}</GroupContext.Provider>
}

interface From {
  rect: DOMRect
  arrow: number | null
  side: string | undefined
  // Where it hangs from, and how far it stands off its place on the way there.
  trigger: DOMRect | undefined
  lift: number
}

function liftOf(element: HTMLElement): number {
  const [, y] = getComputedStyle(element).translate.split(' ')
  return y ? parseFloat(y) : 0
}

// A neighbour of another size hangs its tooltip higher or lower: the tooltip comes
// from the height the last one stood at.
function lift(start: From, element: HTMLElement, trigger: Element | null): number {
  if (!start.trigger || !trigger) return 0
  const to = trigger.getBoundingClientRect()
  const edge = element.dataset.side === 'bottom' ? 'bottom' : 'top'
  return start.lift + start.trigger[edge] - to[edge]
}

function arrowCentre(element: HTMLElement): number | null {
  const arrow = element.querySelector('svg')?.getBoundingClientRect()
  return arrow ? arrow.left + arrow.width / 2 : null
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

// The one shown stays open, even on its way from another one, until the next is
// in place: Radix closes it as the next one opens.
function holdLast(group: Group, owner: string): Shown | null {
  const shown = group.last.current
  // Already on its way out, it is left to fade.
  if (!shown || shown.owner === owner || !shown.element.isConnected || shown.element.dataset.state === 'closed') return null
  shown.setOpen(true)
  return shown
}

// Where it stands now, then gone at once; its way out runs unseen.
function replace(shown: Shown): From {
  const { element, plate } = shown
  const from = {
    rect: plate.getBoundingClientRect(),
    arrow: arrowCentre(element),
    side: element.dataset.side,
    trigger: shown.trigger?.getBoundingClientRect(),
    lift: liftOf(element),
  }
  element.dataset.handoff = 'out'
  shown.setOpen(false)
  return from
}

let returning: Element | null = null

// Focus given back to a control, as a window or a menu does on closing, shows no tooltip: the
// person did not come to the control, and the tooltip would stay with no pointer on
// it until focus moves on. Coming to it from the keyboard again shows it as always.
export function returnFocus(element: HTMLElement) {
  returning = element
  try {
    element.focus()
  } finally {
    returning = null
  }
}

// The same for focus that Radix gives back right after this, as a menu does to its
// button on closing.
export function markFocusGivenBack(element: Element) {
  returning = element
  queueMicrotask(() => {
    if (returning === element) returning = null
  })
}

// A list, as Radix Select and Menu, gives the focus to the row the mouse moves over, and
// Radix would take that focus for the keyboard's and show the tooltip at once. Since a
// key is pressed, focus is the keyboard's again.
let pointerOver: EventTarget | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', event => { if (event.pointerType !== 'touch') pointerOver = event.target }, true)
  window.addEventListener('keydown', () => { pointerOver = null }, true)
}

// What is left goes to the trigger, so a menu can open from a control with a tooltip.
interface TooltipProps extends Omit<ComponentPropsWithRef<typeof RadixTooltip.Trigger>, 'asChild' | 'children'> {
  text: string
  // A second line under the text, as the path of a file: a path breaks only after its
  // separators. The control is described by it alone, its name being the text already.
  detail?: string
  // None has no arrow and shows above, as on the Penpot board. Without room on the
  // chosen side the tooltip takes the other one.
  placement?: TooltipPlacement
  // One element that takes a ref and pointer handlers.
  children: ReactElement
  open?: boolean
  // For a name that may be cut to fit: the tooltip, its whole text, shows only while
  // the control or text in it is cut by an ellipsis.
  whenCut?: boolean
}

// Text of the element or in it that does not fit its place and ends in an ellipsis.
export function isCut(element: Element): boolean {
  return [element, ...element.querySelectorAll('*')].some(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).textOverflow === 'ellipsis')
}

function setRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value)
  else if (ref) ref.current = value
}

// The distance from the control, the arrow comes on top of it.
const OFFSET = 4

export function Tooltip(props: TooltipProps) {
  return props.whenCut ? <CutName {...props} /> : <TooltipBody {...props} />
}

type Handler = (event: SyntheticEvent) => void
type Handlers = Record<string, Handler | undefined>

// Props of a Slot over those of its child, as Radix merges them: both handlers run,
// the child's first, and the classes and styles add up.
function mergeProps(slot: Record<string, unknown>, child: Record<string, unknown>) {
  const merged: Record<string, unknown> = { ...slot, ...child }
  for (const key of Object.keys(slot)) {
    const [mine, theirs] = [slot[key], child[key]]
    if (/^on[A-Z]/.test(key) && typeof mine === 'function' && typeof theirs === 'function') {
      merged[key] = (...args: unknown[]) => { (theirs as (...a: unknown[]) => void)(...args); (mine as (...a: unknown[]) => void)(...args) }
    } else if (key === 'className' && mine && theirs) merged[key] = `${mine} ${theirs}`
    else if (key === 'style' && mine && theirs) merged[key] = { ...(mine as object), ...(theirs as object) }
  }
  return merged
}

// Stands in for the trigger Radix would wrap: Radix gives it its ref and handlers, and it
// hands the ref on to the control, so the control itself is the trigger and the anchor.
interface ForwardProps {
  ref?: Ref<HTMLElement>
  target: RefObject<HTMLElement | null>
  handlers: RefObject<Handlers>
}
function Forward(props: ForwardProps) {
  const { ref, target, handlers, ...radix } = props as ForwardProps & Handlers
  handlers.current = radix
  useLayoutEffect(() => {
    setRef(ref, target.current)
    return () => setRef(ref, null)
  }, [ref, target])
  return null
}

// A name cut to fit is in every row of a long list, as the turns of a transcript, and
// a Radix tooltip costs its mounting for each. It is mounted when the pointer or the
// focus first comes to the control. The control stays the same element, in the same
// place of the tree, so its focus, hover and the refs to it are kept.
function CutName({ children, ref, open, text, detail, placement, whenCut, ...props }: TooltipProps) {
  const [armed, setArmed] = useState(false)
  const element = useRef<HTMLElement | null>(null)
  const radix = useRef<Handlers>({})
  // The pointer move or focus that mounted it, for Radix to have once it is there.
  const pending = useRef<SyntheticEvent | null>(null)
  const mounted = armed || open !== undefined

  // The control's own ref too, as a menu gives one to its item.
  const childRef = (children.props as { ref?: Ref<HTMLElement> }).ref
  const elementRef = useCallback((node: HTMLElement | null) => {
    element.current = node
    setRef(ref, node)
    setRef(childRef, node)
  }, [ref, childRef])

  useEffect(() => {
    const event = pending.current
    pending.current = null
    if (!event || !armed) return
    // The pointer may have left while it mounted.
    if (event.type === 'pointermove' && !(pointerOver instanceof Node && element.current?.contains(pointerOver))) return
    radix.current[event.type === 'focus' ? 'onFocus' : 'onPointerMove']?.(event)
  }, [armed])

  const arm = (event: SyntheticEvent) => {
    pending.current = event
    setArmed(true)
  }
  const own: Handlers = {
    onPointerMove: event => {
      if (mounted) radix.current.onPointerMove?.(event)
      else if ((event as PointerEvent).pointerType !== 'touch') arm(event)
    },
    onPointerLeave: event => {
      if (mounted) radix.current.onPointerLeave?.(event)
      else pending.current = null
    },
    onFocus: event => {
      if (mounted) radix.current.onFocus?.(event)
      // Focus given back, or given by a list to the row under the pointer, shows nothing at once.
      else if (!focusNotShown(event.currentTarget)) arm(event)
    },
  }
  for (const name of ['onPointerDown', 'onBlur', 'onClick'] as const) own[name] = event => radix.current[name]?.(event)
  const merged = mergeProps(mergeProps(own, props), children.props as Record<string, unknown>)
  const control = cloneElement(children, { ...merged, ref: elementRef } as object)

  return (
    <>
      {control}
      {mounted && (
        <TooltipBody text={text} detail={detail} placement={placement} open={open} whenCut={whenCut} forward={{ target: element, handlers: radix }}>
          {children}
        </TooltipBody>
      )}
    </>
  )
}

// Focus that does not show the tooltip at once, whatever the control.
function focusNotShown(control: EventTarget) {
  if (!(control instanceof Node)) return false
  return Boolean((returning && control.contains(returning)) || (pointerOver instanceof Node && control.contains(pointerOver)))
}

function TooltipBody({ text, detail, placement = 'above', children, open, whenCut, onPointerMove, onPointerLeave, onFocus, ref, forward, ...props }: TooltipProps & {
  // The control is rendered by CutName; Radix gets a stand-in that forwards to it.
  forward?: { target: RefObject<HTMLElement | null>; handlers: RefObject<Handlers> }
}) {
  const group = useContext(GroupContext)
  const trigger = useRef<HTMLElement | null>(null)
  const triggerRef = useCallback((node: HTMLElement | null) => {
    trigger.current = node
    setRef(ref, node)
  }, [ref])
  const owner = useId()
  const [shown, setShown] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const plate = useRef<HTMLSpanElement>(null)
  const replacing = useRef<Shown | null>(null)
  const overGap = useRef(false)
  // Whether the name was cut as the pointer came over it.
  const cutOnEnter = useRef<boolean | null>(null)

  useEffect(() => {
    group?.setActive(current => shown ? owner : current === owner ? null : current)
  }, [group?.setActive, shown, owner])

  const worthShowing = () => !whenCut || Boolean(text && trigger.current && isCut(trigger.current))

  const handleOpenChange = (next: boolean) => {
    if (next && !worthShowing()) return
    if (!next && overGap.current) {
      overGap.current = false
      return
    }
    setShown(next)
    if (next && group) replacing.current = holdLast(group, owner)
  }

  // Within the group the pointer only crosses a gap to the next control: Radix
  // closes on leaving, which then does not count.
  const handlePointerLeave = (event: PointerEvent<HTMLButtonElement>) => {
    onPointerLeave?.(event)
    cutOnEnter.current = null
    const to = event.relatedTarget
    overGap.current = Boolean(group && shown && to instanceof Element && to.closest(`[data-tooltip-group="${group.id}"]`))
  }

  // Radix opens on focus unless the handler before it prevents that. Focus that came
  // with the mouse waits as the pointer does: Radix opens it from the move.
  const handleFocus = (event: FocusEvent<HTMLButtonElement>) => {
    onFocus?.(event)
    // The control, also when the focus comes to Radix only once it has mounted.
    if (trigger.current && focusNotShown(trigger.current)) event.preventDefault()
    else if (!worthShowing()) event.preventDefault()
  }

  // A name that fits is not let to Radix at all: it would count as a tooltip shown, and
  // the next one, as the cut name of the row the pointer moves to, would come at once.
  // It is measured once, as the pointer comes over the control.
  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    onPointerMove?.(event)
    cutOnEnter.current ??= worthShowing()
    if (!cutOnEnter.current) event.preventDefault()
  }

  // Radix has placed it: it starts where the one it replaces stood. Its height is
  // taken from the controls: Radix places it once more, lower by the height of the
  // arrow, before it is seen.
  const handlePlaced = () => {
    const element = content.current
    if (!group || !element || !plate.current) return
    group.last.current = { owner, element, plate: plate.current, trigger: trigger.current, setOpen: setShown }
    const last = replacing.current
    replacing.current = null
    delete element.dataset.handoff
    if (!last) return
    const start = replace(last)
    if (start.side !== element.dataset.side) return
    stayAndPoint(element, plate.current, start, lift(start, element, trigger.current))
  }

  return (
    <RadixTooltip.Root
      open={open ?? (group || whenCut ? shown : undefined)}
      onOpenChange={handleOpenChange}
      delayDuration={group?.active ? 0 : undefined}
      // A name cut to fit, or one with its path, may cover the row above it: it lets the
      // pointer through to that row and goes as the pointer leaves the name.
      disableHoverableContent={group || whenCut || detail ? true : undefined}
    >
      <RadixTooltip.Trigger
        asChild
        ref={triggerRef}
        onPointerMove={handlePointerMove} onPointerLeave={handlePointerLeave} onFocus={handleFocus} {...props}>
        {/* The control is the trigger. It is named by the whole name already, so the
            stand-in does not let Radix describe it by the tooltip: a screen reader
            would say the name twice. */}
        {forward ? <Forward target={forward.target} handlers={forward.handlers} /> : children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          ref={content}
          side={placement === 'below' ? 'bottom' : 'top'}
          sideOffset={OFFSET}
          className={cx(styles.tooltip, (whenCut || detail) && styles.passThrough, detail && styles.withDetail)}
          aria-label={detail}
          {...{ onPlaced: handlePlaced } as object}
          onAnimationEnd={event => {
            // Settled, it does not come in again as Radix's opening.
            if (event.target === event.currentTarget && event.animationName.includes('handoffMove')) event.currentTarget.dataset.handoff = 'settled'
          }}
        >
          <span ref={plate} className={styles.plate} aria-hidden />
          <span className={styles.text}>{text}</span>
          {detail && <span className={styles.detail}>{breakAfterSeparators(detail)}</span>}
          {placement !== 'none' && <RadixTooltip.Arrow className={styles.arrow} />}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  )
}

// A path breaks after a separator and nowhere else, unless one folder alone is wider:
// its spaces and hyphens do not break.
function breakAfterSeparators(path: string) {
  return path
    .split(/(?<=[\\/])/)
    .map(part => part.replaceAll(' ', '\u00a0').replaceAll('-', '\u2011'))
    .flatMap((part, index) => index ? [<wbr key={index} />, part] : [part])
}

// The block keeps its place and grows or shrinks about its middle, moving only as
// far as it must to keep the arrow under it; the arrow travels to the new control.
function stayAndPoint(element: HTMLElement, plate: HTMLElement, start: From, dy: number) {
  const rect = element.getBoundingClientRect()
  const arrow = element.querySelector('svg')
  const pointsAt = arrowCentre(element)
  const middle = rect.left + rect.width / 2
  const from = start.rect.left + start.rect.width / 2
  // The arrow stays clear of the rounded corners.
  const margin = (arrow?.getBoundingClientRect().width ?? 0) / 2 + parseFloat(getComputedStyle(plate).borderTopLeftRadius)
  const half = rect.width / 2 - margin
  const under = pointsAt === null ? middle : clamp(from, pointsAt - half, pointsAt + half)
  // Nor does it leave the window, as Radix keeps it in.
  const to = clamp(under, Math.min(middle, rect.width / 2), Math.max(middle, innerWidth - rect.width / 2))
  const offset = to - middle
  element.style.translate = `${offset}px 0`
  element.style.setProperty('--handoff-shift', `${from - middle}px ${dy}px`)
  // The plate starts at the width of the one it replaces, and the text, which is
  // already the new one, shows only over it.
  const inset = (rect.width - start.rect.width) / 2
  element.style.setProperty('--handoff-inset', `${inset}px`)
  element.style.setProperty('--handoff-clip', `${Math.max(0, inset - parseFloat(getComputedStyle(element).paddingLeft))}px`)
  if (arrow && pointsAt !== null) {
    // Turned over below the control, the arrow counts x the other way.
    const sign = element.dataset.side === 'bottom' ? -1 : 1
    arrow.style.translate = `${-offset * sign}px 0`
    const arrowFrom = (start.arrow ?? pointsAt) - pointsAt - (from - middle)
    arrow.style.setProperty('--handoff-arrow', `${arrowFrom * sign}px 0`)
  }
  element.dataset.handoff = 'in'
}
