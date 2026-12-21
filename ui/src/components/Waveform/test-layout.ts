import { act } from '@testing-library/react'
import { vi } from 'vitest'

// jsdom lays nothing out and reads no CSS modules: for a test, every element is
// width wide, the bars of either size are 3 px wide and 2 px apart, whatever the
// tokens say (bars.test.ts checks those), and
// resize() changes the width and tells the ResizeObservers, as a window does.
// Undone by vi.restoreAllMocks() and vi.unstubAllGlobals().
const TOKENS: Record<string, string> = { '--size-waveform-bar-large': '3px', '--size-waveform-bar-small': '3px' }
const GAP = '2px'

export function layOut(width: number) {
  let current = width
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => current)
  const computed = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo)
    return new Proxy(style, {
      get(target, key) {
        if (key === 'columnGap') return GAP
        if (key === 'getPropertyValue') return (name: string) => TOKENS[name] ?? target.getPropertyValue(name)
        const value = Reflect.get(target, key)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  })
  const observers = new Set<ResizeObserverCallback>()
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: ResizeObserverCallback) {}
    observe() { observers.add(this.callback) }
    unobserve() {}
    disconnect() { observers.delete(this.callback) }
  })
  return {
    resize(next: number) {
      current = next
      act(() => { for (const callback of observers) callback([], {} as ResizeObserver) })
    },
  }
}
