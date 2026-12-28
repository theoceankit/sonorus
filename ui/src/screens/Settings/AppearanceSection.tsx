import { useEffect, useState } from 'react'
import { weekdayNames } from '../../components/Calendar/calendar-days'
import { Button } from '../../components/Button/Button'
import { FieldRow } from '../../components/FieldRow/FieldRow'
import { Inline } from '../../components/Inline/Inline'
import { SectionCard } from '../../components/SectionCard/SectionCard'
import { Select } from '../../components/Select/Select'
import { Slider } from '../../components/Slider/Slider'
import { toast } from '../../components/Toast/toast-store'
import { markNotImplemented } from '../../not-implemented'
import type { FirstDayOfWeek, ThemeSource, TitleBar } from '../../platform/electron-api'
import { resolveFirstDay, settingsStore, useSettings } from '../../platform/settings'
import { setThemeSource } from '../../platform/theme'
import { useActiveTitleBar } from '../../platform/title-bar'
import { useRecording } from '../../recording/RecordingProvider'
import { LANGUAGES } from '../../transcribe/languages'
import styles from './Settings.module.css'

const SCALE = { min: 50, max: 200, step: 5 }
const SCALE_MARKS = [50, 100, 150, 200].map(value => ({ value, label: `${value}%` }))

const INTERFACE_LANGUAGES = LANGUAGES.filter(({ code }) => code !== 'auto').map(({ code, label }) => ({ value: code, label }))

const THEMES: { value: ThemeSource, label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const TITLE_BARS: { value: TitleBar, label: string }[] = [
  { value: 'compact', label: 'Compact' },
  { value: 'system', label: 'System' },
]

const bridge = () => (typeof window === 'undefined' ? undefined : window.electronAPI)

// The slider follows the pointer; the zoom and the file change once it lets go.
function InterfaceScale({ saved }: { saved: number }) {
  const [scale, setScale] = useState(saved)
  useEffect(() => setScale(saved), [saved])
  const commit = (value: number) => {
    void bridge()?.setZoom(value / 100).catch(() => {})
    void settingsStore().patch({ scale: value })
  }
  return (
    <FieldRow label="Interface scale" hint="Affects type sizes and spacing." stacked>
      <Inline gap={3} align="start" className={styles.scale}>
        <Slider
          label="Interface scale"
          orientation="horizontal"
          {...SCALE}
          value={scale}
          onChange={setScale}
          onCommit={commit}
          marks={SCALE_MARKS}
          valueText={value => `${value}%`}
        />
        <span className={styles.scaleValue} aria-hidden>{scale}%</span>
      </Inline>
    </FieldRow>
  )
}

// The window takes the theme at once; the choice is saved for the next start.
function Theme({ saved }: { saved: ThemeSource }) {
  const change = (value: string) => {
    const source = value as ThemeSource
    void setThemeSource(source)
    void settingsStore().patch({ theme: source })
  }
  return (
    <FieldRow label="Theme" hint="Light, dark, or as the system is set.">
      <div className={styles.stretch}>
        <Select aria-label="Theme" value={saved} options={THEMES} onValueChange={change} />
      </div>
    </FieldRow>
  )
}

// An open window cannot change its title bar: the choice is for the next start, which the
// note offers while the two differ. A recording is never cut short for it.
function TitleBarField({ saved, active }: { saved: TitleBar; active: TitleBar }) {
  const recording = useRecording().phase !== 'idle'
  const [restarting, setRestarting] = useState(false)
  const restart = async () => {
    setRestarting(true)
    try {
      // The app starts again with what the file holds.
      await settingsStore().patch({ titleBar: saved })
      if (await bridge()?.relaunchApp() === 'restarting') return
    } catch (error) {
      toast({ message: `Could not restart: ${(error as Error).message}`, type: 'error' })
    }
    setRestarting(false)
  }
  const note = saved !== active && (
    <Inline gap={2} justify="between" role="status" className={styles.languageNotice}>
      <span>Restart Sonorus to change the title bar.{recording && ' Stop the recording to restart.'}</span>
      <Button variant="secondary" size="small" disabled={recording || restarting} onClick={() => void restart()}>Restart</Button>
    </Inline>
  )
  return (
    <FieldRow label="Title bar" hint="Window buttons in the app's own bar, or the system's title bar above it." note={note || undefined}>
      <Select
        aria-label="Title bar"
        value={saved}
        options={TITLE_BARS}
        onValueChange={value => void settingsStore().patch({ titleBar: value as TitleBar })}
      />
    </FieldRow>
  )
}

// Where the week starts: This week of the sidebar and the calendars follow it.
// Automatic says which day the system gives.
function FirstDayOfWeekField({ value }: { value: FirstDayOfWeek }) {
  const automatic = weekdayNames(resolveFirstDay('auto'))[0].long
  const options: { value: FirstDayOfWeek; label: string }[] = [
    { value: 'auto', label: `Automatic (${automatic})` },
    { value: 'monday', label: 'Monday' },
    { value: 'sunday', label: 'Sunday' },
    { value: 'saturday', label: 'Saturday' },
  ]
  return (
    <FieldRow label="First day of week" hint="Where This week in the sidebar and the calendars start. Automatic follows the system's region.">
      <Select
        aria-label="First day of week"
        value={value}
        options={options}
        onValueChange={next => void settingsStore().patch({ firstDayOfWeek: next as FirstDayOfWeek })}
      />
    </FieldRow>
  )
}

// How the app looks and where its weeks start. The language is not there yet: the interface has one language.
export function AppearanceSection() {
  const settings = useSettings()
  const activeTitleBar = useActiveTitleBar()
  if (!settings) return null
  return (
    <>
      <SectionCard title="Interface">
        <Theme saved={THEMES.some(({ value }) => value === settings.theme) ? settings.theme : 'system'} />
        {activeTitleBar && <TitleBarField saved={settings.titleBar === 'system' ? 'system' : 'compact'} active={activeTitleBar} />}
        <FieldRow label="App language" hint="Language used across menus and dialogs.">
          <div className={styles.stretch} {...markNotImplemented('settings.app-language')}>
            <Select aria-label="App language" value="en" options={INTERFACE_LANGUAGES} onValueChange={() => {}} />
          </div>
        </FieldRow>
        <InterfaceScale saved={settings.scale} />
      </SectionCard>
      <SectionCard title="Dates">
        <FirstDayOfWeekField value={settings.firstDayOfWeek} />
      </SectionCard>
    </>
  )
}
