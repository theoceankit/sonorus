import { useEffect, useState } from 'react'
import type { TitleBar } from './electron-api'

// The title bar this window has, which stays until the app restarts: null until the main
// process has said, and where there is no choice (macOS, no Electron).
export function useActiveTitleBar(): TitleBar | null {
  const [active, setActive] = useState<TitleBar | null>(null)
  useEffect(() => {
    let current = true
    const bridge = typeof window === 'undefined' ? undefined : window.electronAPI
    bridge?.getTitleBar?.().catch(() => null).then(value => { if (current) setActive(value) })
    return () => { current = false }
  }, [])
  return active
}
