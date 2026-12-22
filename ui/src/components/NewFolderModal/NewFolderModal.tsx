import { useState, type KeyboardEvent } from 'react'
import { Modal } from '../Modal/Modal'
import { ModalBody } from '../ModalBody/ModalBody'
import { ModalFooter } from '../ModalFooter/ModalFooter'
import { ModalHeader } from '../ModalHeader/ModalHeader'
import { TextField } from '../TextField/TextField'

const NAME_MAX_LENGTH = 200

interface NewFolderModalProps {
  initialName?: string
  // Names are unique, whatever their case.
  isNameTaken?: (name: string) => boolean
  // How many recordings go into it once it is made; the button says so.
  moving?: number
  onCreate: (name: string) => void
  onClose: () => void
  open?: boolean
  onExited?: () => void
  // For a story: the window in place.
  preview?: boolean
}

export function NewFolderModal({ initialName = '', isNameTaken, moving = 0, onCreate, onClose, open = true, onExited, preview }: NewFolderModalProps) {
  const [name, setName] = useState(initialName)
  const trimmed = name.trim()
  const taken = trimmed !== '' && (isNameTaken?.(trimmed) ?? false)
  const submit = () => { if (trimmed && !taken) onCreate(trimmed) }
  return (
    <Modal size="small" open={open} onExited={onExited} preview={preview} onOpenChange={next => { if (!next) onClose() }}>
      <ModalHeader title="New folder" />
      <ModalBody>
        <TextField
          data-modal-start
          label="Name"
          placeholder="Folder name"
          maxLength={NAME_MAX_LENGTH}
          value={name}
          helper={moving > 1 ? `${moving} recordings will be moved to it.` : undefined}
          error={taken ? `There is already a folder named "${trimmed}".` : undefined}
          onChange={event => setName(event.target.value)}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            submit()
          }}
        />
      </ModalBody>
      <ModalFooter confirm={{ children: moving > 0 ? 'Create and move' : 'Create', disabled: !trimmed || taken, onClick: submit }} />
    </Modal>
  )
}
