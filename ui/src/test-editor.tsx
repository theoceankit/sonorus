import { useState } from 'react'
import { useSpeakers, useTranscripts } from './api/queries'
import { useTranscriptPlayback } from './screens/Editor/EditorPlayer'
import { useLingering } from './presence'
import { useSettingsDialog } from './screens/Settings/SettingsProvider'
import { SpeakersDialog } from './screens/Speakers/SpeakersDialog'

// Stands in for the Editor in tests of the windows opened over it:
//
//   vi.mock('../Editor/EditorScreen', () => import('../../test-editor'))
//
// The Editor is some 840 elements that a test of Settings or Speakers renders, updates
// and searches for nothing; here are only its buttons that open them. Everything else of
// the App is real: its providers, the queue's events, the toasts, the windows themselves
// (docs/ui/electron/development.md, Tests of a whole screen).
export function EditorScreen() {
  const settings = useSettingsDialog()
  const transcripts = useTranscripts()
  const speakers = useSpeakers()
  const playback = useTranscriptPlayback(null)
  const [speakersOpen, setSpeakersOpen] = useState(false)
  const speakersWindow = useLingering(speakersOpen ? true : null)
  return (
    <>
      <button aria-label="Settings" onClick={() => settings.open()} />
      <button aria-label="Speakers" onClick={() => setSpeakersOpen(true)} />
      {!!transcripts.data?.length && speakers.data && <section aria-label="This week" />}
      {speakersWindow.value && (
        <SpeakersDialog
          key={speakersWindow.key}
          open={speakersWindow.open}
          playback={playback}
          onClose={() => setSpeakersOpen(false)}
          onExited={speakersWindow.exited}
          onOpenRecording={() => {}}
        />
      )}
    </>
  )
}
