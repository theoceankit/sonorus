import { useLayoutEffect, useState } from 'react'
import { barCount } from './bars'

// The bars that fit a waveform, each as wide as the token (a CSS custom property)
// with the waveform's gap between them, measured before paint and again on resize.
// Until the waveform is there, or where nothing is laid out, fallback. onBarCount
// hears only counts measured on the waveform, never the fallback it starts with.
export function useBarCount(waveform: HTMLElement | null, token: string, fallback: number, onBarCount?: (count: number) => void) {
  const [count, setCount] = useState<number | null>(null)
  useLayoutEffect(() => {
    if (!waveform) return
    const measure = () => {
      const style = getComputedStyle(waveform)
      const bar = parseFloat(style.getPropertyValue(token))
      setCount(barCount(waveform.clientWidth, bar, parseFloat(style.columnGap) || 0, fallback))
    }
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(waveform)
    return () => resized.disconnect()
  }, [waveform, token, fallback])
  useLayoutEffect(() => { if (count !== null) onBarCount?.(count) }, [count, onBarCount])
  return count ?? fallback
}
