import { Modal } from '../../components/Modal/Modal'
import { ModalBody } from '../../components/ModalBody/ModalBody'
import { ModalFooter } from '../../components/ModalFooter/ModalFooter'
import { ModalHeader } from '../../components/ModalHeader/ModalHeader'

interface DeleteFolderDialogProps {
  name: string
  // The recordings in it, the pinned ones too. An empty folder is deleted without asking.
  count: number
  open: boolean
  onDelete: () => void
  onClose: () => void
  onExited?: () => void
}

export function DeleteFolderDialog({ name, count, open, onDelete, onClose, onExited }: DeleteFolderDialogProps) {
  return (
    <Modal type="danger" open={open} onExited={onExited} onOpenChange={next => { if (!next) onClose() }}>
      <ModalHeader title={`Delete folder "${name}"?`} />
      <ModalBody>
        {count === 1 ? 'The recording in it is kept, without a folder.' : `The ${count} recordings in it are kept, without a folder.`}
      </ModalBody>
      <ModalFooter confirm={{ children: 'Delete folder', onClick: onDelete }} />
    </Modal>
  )
}
