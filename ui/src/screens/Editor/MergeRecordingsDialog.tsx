import { Modal } from '../../components/Modal/Modal'
import { ModalBody } from '../../components/ModalBody/ModalBody'
import { ModalFooter } from '../../components/ModalFooter/ModalFooter'
import { ModalHeader } from '../../components/ModalHeader/ModalHeader'
import { mergeRecordingsPrompt } from './recordings'

export interface RecordingToMerge {
  id: number
  title: string
}

interface MergeRecordingsDialogProps {
  // Earlier first, as they will follow one another (mergeOrder()).
  recordings: [RecordingToMerge, RecordingToMerge]
  open: boolean
  // Merge was pressed: the dialog closes at once, the merge goes on in the sidebar.
  onMerge: (recordings: [RecordingToMerge, RecordingToMerge]) => void
  onClose: () => void
  onExited: () => void
}

// The question before two recordings become one, by a drop or from the menu. As a
// deletion, it cannot be undone: a danger dialog, starting on Cancel.
export function MergeRecordingsDialog({ recordings, open, onMerge, onClose, onExited }: MergeRecordingsDialogProps) {
  const [earlier, later] = recordings
  const prompt = mergeRecordingsPrompt(earlier.title, later.title)
  return (
    <Modal type="danger" open={open} onExited={onExited} onOpenChange={next => { if (!next) onClose() }}>
      <ModalHeader title={prompt.title} />
      <ModalBody><div>{prompt.body}<br />{prompt.warning}</div></ModalBody>
      <ModalFooter confirm={{ children: 'Merge', onClick: () => { onMerge(recordings); onClose() } }} />
    </Modal>
  )
}
