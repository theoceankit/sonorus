import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { SettingsSection } from './sections'

// Search over the text of Settings. Components mark what is found with data-search-text
// (SectionCard, FieldRow, ModelRow, the heading of a section), so a new setting made of
// them is found with nothing to add here.

// Unit by unit, so the places in the small letters are those in the text: a letter whose
// small form is longer stays as it is.
const lower = (text: string) => text.split('').map(unit => {
  const small = unit.toLowerCase()
  return small.length === unit.length ? small : unit
}).join('')

function matchesIn(element: Element, query: string): Range[] {
  const nodes: Text[] = []
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  const text = lower(nodes.map(node => node.data).join(''))
  // The node a place in the text falls in; an end belongs to the node it closes.
  const place = (offset: number, end: boolean): [Text, number] => {
    let start = 0
    for (const node of nodes) {
      const stop = start + node.length
      if (end ? offset <= stop : offset < stop) return [node, offset - start]
      start = stop
    }
    throw new RangeError('A match outside its text')
  }
  const ranges: Range[] = []
  for (let at = text.indexOf(query); at !== -1; at = text.indexOf(query, at + query.length)) {
    const range = document.createRange()
    range.setStart(...place(at, false))
    range.setEnd(...place(at + query.length, true))
    ranges.push(range)
  }
  return ranges
}

// Every match in the marked texts of root, in their order. What a Reveal is closing (inert) is out.
export function findMatches(root: Element, query: string): Range[] {
  const sought = lower(query.trim())
  if (!sought) return []
  return [...root.querySelectorAll('[data-search-text]')]
    .filter(element => !element.closest('[inert]'))
    .flatMap(element => matchesIn(element, sought))
}

// Named in SettingsDialog.module.css. Painted by the browser over the text as it is:
// nothing is added to the page.
const HIGHLIGHT = 'settings-search'

function mark(ranges: Range[]) {
  if (typeof CSS === 'undefined' || !CSS.highlights) return
  if (ranges.length) CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges))
  else CSS.highlights.delete(HIGHLIGHT)
}

const scrollTo = (match: Range) => match.startContainer.parentElement?.closest('[data-search-text]')?.scrollIntoView?.({ block: 'center' })

export type SearchCounts = ReadonlyMap<string, number>

const same = (a: SearchCounts | null, b: SearchCounts) => a?.size === b.size && [...b].every(([id, count]) => a.get(id) === count)

// The matches of query in each section of root (data-section), counted again as their text
// changes, and marked in the open one: the number at a section and the marks in it are one
// list. counts is null without a query. Every section must be on the page meanwhile.
export function useSettingsSearch(root: HTMLElement | null, query: string, open: SettingsSection) {
  const active = query.trim() !== ''
  const [counts, setCounts] = useState<SearchCounts | null>(null)
  const reveal = useRef(false)

  useLayoutEffect(() => {
    if (!root || !active) {
      setCounts(null)
      reveal.current = false
      return undefined
    }
    const search = () => {
      const next = new Map<string, number>()
      let shown: Range[] = []
      for (const section of root.querySelectorAll<HTMLElement>('[data-section]')) {
        const id = section.dataset.section!
        const ranges = findMatches(section, query)
        next.set(id, ranges.length)
        if (id === open) shown = ranges
      }
      mark(shown)
      setCounts(before => (same(before, next) ? before : next))
      if (reveal.current && shown.length) {
        reveal.current = false
        scrollTo(shown[0])
      }
    }
    search()
    const changed = new MutationObserver(search)
    changed.observe(root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['inert'] })
    return () => {
      changed.disconnect()
      mark([])
    }
  }, [root, active, query, open])

  // Scrolls to the first match of a section: the open one now, another once it is open.
  const revealIn = useCallback((id: SettingsSection) => {
    if (id !== open) {
      reveal.current = true
      return
    }
    const section = root?.querySelector(`[data-section="${id}"]`)
    const first = section && findMatches(section, query)[0]
    if (first) scrollTo(first)
  }, [root, query, open])

  return { active, counts, revealIn }
}
