import { useEffect, useState, type ComponentType } from 'react'
import { Modal } from '../../components/Modal/Modal'
import { ModalHeader } from '../../components/ModalHeader/ModalHeader'
import { NavTab } from '../../components/NavTab/NavTab'
import { SearchField } from '../../components/SearchField/SearchField'
import { ScrollBar } from '../../components/ScrollBar/ScrollBar'
import { Stack } from '../../components/Stack/Stack'
import { TabPanel, Tabs } from '../../components/Tabs/Tabs'
import { AlignmentSection } from './AlignmentSection'
import { AppearanceSection } from './AppearanceSection'
import { AudioSection } from './AudioSection'
import { DataSection } from './DataSection'
import { GeneralSection } from './GeneralSection'
import { GpuSection } from './GpuSection'
import { IntegrationsSection } from './IntegrationsSection'
import { ModelsSection } from './ModelsSection'
import { NotificationsSection } from './NotificationsSection'
import { useGpu } from '../../settings/gpu'
import { useSettingsSearch } from './settings-search'
import { formatAppVersion, SECTIONS, type SettingsSection } from './sections'
import styles from './SettingsDialog.module.css'

export interface SettingsDialogProps {
  open: boolean
  section: SettingsSection
  onSectionChange: (section: SettingsSection) => void
  onClose: () => void
  // Drawn in place, for a board of states.
  preview?: boolean
  // Already typed in the search, for a story.
  initialQuery?: string
}

const PANELS: Record<SettingsSection, ComponentType> = {
  general: GeneralSection,
  appearance: AppearanceSection,
  models: ModelsSection,
  alignment: AlignmentSection,
  audio: AudioSection,
  notifications: NotificationsSection,
  gpu: GpuSection,
  integrations: IntegrationsSection,
  data: DataSection,
}

// macOS has no GPU acceleration: no section for it.
function useGpuHidden() {
  const [platform, setPlatform] = useState<string | null>(null)
  const { state } = useGpu()
  useEffect(() => {
    let current = true
    window.electronAPI?.getPlatform().then(read => { if (current) setPlatform(read) }).catch(() => {})
    return () => { current = false }
  }, [])
  return platform === 'darwin' || state.status?.blocked_reason === 'unsupported_platform'
}

function useAppVersion() {
  const [version, setVersion] = useState(() => formatAppVersion(undefined))
  useEffect(() => {
    let current = true
    window.electronAPI?.getAppVersion()
      .then(read => { if (current) setVersion(formatAppVersion(read)) })
      .catch(() => {})
    return () => { current = false }
  }, [])
  return version
}

// Settings apply as they change: there is nothing to save, and the window only closes.
export function SettingsDialog({ open, section, onSectionChange, onClose, preview, initialQuery = '' }: SettingsDialogProps) {
  const version = useAppVersion()
  const gpuHidden = useGpuHidden()
  const [area, setArea] = useState<HTMLElement | null>(null)
  const sections = SECTIONS.filter(entry => entry.id !== 'gpu' || !gpuHidden)
  const current = sections.find(entry => entry.id === section) ?? sections[0]
  const [query, setQuery] = useState(initialQuery)
  // Closing forgets the search.
  if (!open && query) setQuery('')
  const [content, setContent] = useState<HTMLElement | null>(null)
  const search = useSettingsSearch(content, query, current.id)
  const { counts } = search
  const openFirstMatch = () => {
    const first = sections.find(entry => counts?.get(entry.id))
    if (!first) return
    search.revealIn(first.id)
    onSectionChange(first.id)
  }
  return (
    // Opened from anywhere, also from another window, which then stays under it.
    <Modal size="large" scrim="auto" open={open} preview={preview} onOpenChange={next => { if (!next) onClose() }}>
      <ModalHeader title="Settings" />
      <Tabs
        orientation="vertical"
        aria-label="Settings sections"
        value={current.id}
        onValueChange={value => onSectionChange(value as SettingsSection)}
        className={styles.columns}
        header={(
          <div>
            <SearchField
              aria-label="Search settings"
              placeholder="Search settings"
              value={query}
              onValueChange={setQuery}
              onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) openFirstMatch() }}
            />
            {search.active && (
              <div role="status">
                {counts && [...counts.values()].every(count => count === 0) && <p className={styles.nothing}>No settings found</p>}
              </div>
            )}
          </div>
        )}
        // Opening starts on the section, not on its first control.
        tabs={sections.map(entry => <NavTab key={entry.id} value={entry.id} icon={entry.icon} matches={counts?.get(entry.id)} {...(entry.id === current.id ? { 'data-modal-start': true } : {})}>{entry.label}</NavTab>)}
        footer={(
          <Stack gap={1}>
            <span className={styles.version}>{version}</span>
            {/* The attribution the licences of the bundled parts ask for: a page of the
                documentation, which main opens in the browser (electron/links.js). */}
            <button type="button" className={styles.thirdParty} onClick={() => void window.electronAPI?.openThirdPartyComponents()}>
              Third-party components
            </button>
          </Stack>
        )}
      >
        <div ref={setContent} className={styles.content}>
          {/* While searching every section is on the page, the closed ones hidden: what is
              counted is the text they really show, and no list of texts can fall behind it. */}
          {sections.filter(entry => search.active || entry.id === current.id).map(entry => {
            const Panel = PANELS[entry.id]
            const shown = entry.id === current.id
            return (
              <TabPanel
                key={entry.id}
                value={entry.id}
                ref={shown ? setArea : undefined}
                forceMount
                hidden={!shown}
                className={styles.panel}
                data-section={entry.id}
                data-modal-body={shown || undefined}
              >
                <h2 className={styles.heading} data-search-text>{entry.label}</h2>
                <Panel />
              </TabPanel>
            )
          })}
          <ScrollBar area={area} />
        </div>
      </Tabs>
    </Modal>
  )
}
