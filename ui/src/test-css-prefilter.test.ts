import { afterEach, expect, test, vi } from 'vitest'
import { matchedAs, prototype, splitSelectorList } from './test-css-prefilter'

afterEach(() => {
  vi.restoreAllMocks()
  document.head.querySelectorAll('style[data-probe]').forEach(style => style.remove())
})

function addStyle(css: string) {
  const style = document.createElement('style')
  style.dataset.probe = ''
  style.textContent = css
  document.head.append(style)
}

function element(className: string, tag = 'div') {
  const node = document.createElement(tag)
  node.className = className
  document.body.append(node)
  return node
}

test('jsdom asks the patched prefilter, which finds the class inside :where()', () => {
  const extract = vi.spyOn(prototype, 'extractSubjects')
  addStyle(':where(.probeA:not(:disabled)):hover::before { color: red }')
  getComputedStyle(element('probeA'))
  const call = extract.mock.calls.findIndex(([selector]) => selector.startsWith(':where(.probeA'))
  expect(call).toBeGreaterThanOrEqual(0)
  expect(extract.mock.results[call].value).toEqual([{ attr: null, className: 'probeA', id: null, tag: null }])
})

test('the cascade is the same: a :where() rule applies to its elements and loses to any class', () => {
  addStyle(`
    :where(.probeB) { visibility: hidden; pointer-events: none }
    :where(.probeB[data-state='open']) { visibility: visible }
    .probeOther { pointer-events: auto }
    :where(.probeE .probeF) { display: none }
  `)
  const closed = element('probeB')
  const open = element('probeB')
  open.dataset.state = 'open'
  expect(getComputedStyle(closed).visibility).toBe('hidden')
  expect(getComputedStyle(open).visibility).toBe('visible')
  expect(getComputedStyle(element('probeB probeOther')).pointerEvents).toBe('auto')
  expect(getComputedStyle(element('unrelated')).visibility).toBe('visible')
  const outer = element('probeE')
  const inner = document.createElement('span')
  inner.className = 'probeF'
  outer.append(inner)
  expect(getComputedStyle(inner).display).toBe('none')
  expect(getComputedStyle(element('probeF')).display).not.toBe('none')
})

test('a selector list splits only at the commas outside brackets and strings', () => {
  expect(splitSelectorList(":where(.a:not(:disabled, [x='1,2'])), .b, [title=\"a,b\"]"))
    .toEqual([":where(.a:not(:disabled, [x='1,2']))", '.b', '[title="a,b"]'])
})

test('only a selector that is one :where() of one selector and plain pseudos gets its keys', () => {
  const extract = vi.spyOn(prototype, 'extractSubjects')
  addStyle(':where(.probeG) :where(.probeH) { color: red } :where(.probeI):not(.probeJ) { color: red } :where(.probeK, .probeL) { color: red }')
  getComputedStyle(element('probeH'))
  const keys = (start: string) => extract.mock.results[extract.mock.calls.findIndex(([s]) => s.startsWith(start))].value
  expect(keys(':where(.probeG)')).toEqual([{ attr: null, className: null, id: null, tag: null }])
  expect(keys(':where(.probeI)')).toEqual([{ attr: null, className: null, id: null, tag: null }])
  expect(keys(':where(.probeK')).toEqual([{ attr: null, className: null, id: null, tag: null }])
})

test('a rule of ::before or ::after is not matched; :where(X) is matched as X', () => {
  expect(matchedAs(':where(.a:not(:disabled)):hover::before')).toBe('never')
  expect(matchedAs('.a::before, .b > .c::after')).toBe('never')
  expect(matchedAs(":where(.a:disabled), :where(.a[aria-disabled='true'])")).toBe(".a:disabled, .a[aria-disabled='true']")
  // Left to jsdom: what is not one of these all through.
  for (const selector of ['.a', '.a, .b::before', '.a::selection', ':where(.a):hover', ':where(.a) .b', ':where(.a), .b', ':where(.a) :where(.b)']) {
    expect(matchedAs(selector)).toBeNull()
  }
})

test('the shortcuts change no style', () => {
  addStyle(`
    .probeM { color: rgb(1, 2, 3) }
    .probeM::before, .probeM::after { color: rgb(9, 9, 9); display: none }
    :where(.probeN:disabled), :where(.probeN[aria-disabled='true']) { visibility: hidden; color: rgb(7, 7, 7) }
    .probeO { color: rgb(4, 5, 6) }
  `)
  expect(getComputedStyle(element('probeM')).color).toBe('rgb(1, 2, 3)')
  expect(getComputedStyle(element('probeM')).display).toBe('block')
  const enabled = element('probeN', 'button') as HTMLButtonElement
  const disabled = element('probeN probeO', 'button') as HTMLButtonElement
  disabled.disabled = true
  const marked = element('probeN')
  marked.setAttribute('aria-disabled', 'true')
  expect(getComputedStyle(enabled).visibility).toBe('visible')
  expect(getComputedStyle(marked).visibility).toBe('hidden')
  expect(getComputedStyle(marked).color).toBe('rgb(7, 7, 7)')
  // Zero specificity: a class before or after it wins.
  expect(getComputedStyle(disabled).visibility).toBe('hidden')
  expect(getComputedStyle(disabled).color).toBe('rgb(4, 5, 6)')
})
