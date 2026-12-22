import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { folderNameTaken, inFolder, sortFolders } from '../../api/folders'
import { useCreateFolder, useDeleteFolder, useFolders, useMoveToFolder, useRenameFolder, useTranscripts } from '../../api/queries'
import type { Folder } from '../../api/types'
import { FolderOptions } from '../../components/FolderOptions/FolderOptions'
import { NewFolderModal } from '../../components/NewFolderModal/NewFolderModal'
import { toast } from '../../components/Toast/toast-store'
import { savedExpanded, settingsStore } from '../../platform/settings'
import { useLingering } from '../../presence'
import { placeIds, type DropPlace } from '../../reorder'
import { DeleteFolderDialog } from './DeleteFolderDialog'

const NONE: Folder[] = []

// The folders in the order to show them.
export function useSortedFolders(): Folder[] {
  const folders = useFolders().data
  return useMemo(() => (folders ? sortFolders(folders) : NONE), [folders])
}

// Folds a folder of the sidebar or unfolds it, kept in the settings.
export function expandFolder(id: number, expanded: boolean) {
  const others = savedExpanded(settingsStore().current()?.expandedFolders).filter(other => other !== id)
  void settingsStore().patch({ expandedFolders: expanded ? [...others, id] : others })
}

function useMovedText() {
  const transcripts = useTranscripts().data
  return useCallback((ids: readonly number[]) => {
    const title = ids.length === 1 ? transcripts?.find(item => item.id === ids[0])?.title : undefined
    return title ? `"${title}"` : ids.length === 1 ? 'the recording' : `${ids.length} recordings`
  }, [transcripts])
}

// Moves recordings into a folder, or out of theirs with null, and says where they went.
// Those there already are left out. With at, they stand there by that recording, in the
// order given. It goes on once the menu it was chosen in is gone.
export function useMoveRecordings() {
  const transcripts = useTranscripts().data
  const folders = useFolders().data
  const { mutateAsync } = useMoveToFolder()
  const movedText = useMovedText()
  return useCallback(async (ids: readonly number[], folderId: number | null, at?: { targetId: number; place: DropPlace }) => {
    const moving = ids.filter(id => (transcripts?.find(item => item.id === id)?.folder_id ?? null) !== folderId)
    if (moving.length === 0) return
    const order = at && folderId !== null
      ? placeIds(inFolder(transcripts ?? [], folderId).map(item => item.id), ids, at.targetId, at.place)
      : undefined
    const what = movedText(moving)
    try {
      await mutateAsync({ transcriptIds: moving, folderId, order })
      const name = folders?.find(folder => folder.id === folderId)?.name
      toast({ message: folderId === null ? `Removed ${what} from the folder.` : `Moved ${what} to "${name}".` })
    } catch (error) {
      toast({ message: `Could not move ${what}: ${(error as Error).message}`, type: 'error' })
    }
  }, [transcripts, folders, mutateAsync, movedText])
}

// The items that put recordings into a folder, in the menu of a row and over the title.
export function RecordingFolderOptions({ ids, onNewFolder }: { ids: readonly number[]; onNewFolder: (ids: number[]) => void }) {
  const transcripts = useTranscripts().data
  const folders = useSortedFolders()
  const move = useMoveRecordings()
  const inFolders = new Set(ids.map(id => transcripts?.find(item => item.id === id)?.folder_id ?? null))
  return (
    <FolderOptions
      folders={folders}
      folderId={inFolders.size === 1 ? [...inFolders][0] : undefined}
      onSelect={folderId => { void move(ids, folderId) }}
      onNewFolder={() => onNewFolder([...ids])}
    />
  )
}

// What the sidebar does with folders themselves: New folder, with recordings that go
// into it or empty, a new name, and Delete folder, which asks unless the folder is empty.
export function useFolderActions(): {
  newFolder: (ids: number[]) => void
  renameFolder: (id: number, typed: string | null) => void
  deleteFolder: (folder: { id: number; name: string }) => void
  dialogs: ReactNode
} {
  const transcripts = useTranscripts().data
  const folders = useFolders().data ?? NONE
  const { mutateAsync: create } = useCreateFolder()
  const { mutate: rename } = useRenameFolder()
  const { mutate: remove } = useDeleteFolder()
  const movedText = useMovedText()
  const [making, setMaking] = useState<number[] | null>(null)
  const [deleting, setDeleting] = useState<{ id: number; name: string; count: number } | null>(null)
  const newDialog = useLingering(making)
  const deleteDialog = useLingering(deleting)

  const renameFolder = (id: number, typed: string | null) => {
    const name = typed?.trim()
    if (!name || name === folders.find(folder => folder.id === id)?.name) return
    if (folderNameTaken(folders, name, id)) return toast({ message: `There is already a folder named "${name}".`, type: 'error' })
    rename({ folderId: id, name }, { onError: error => toast({ message: `Could not rename: ${error.message}`, type: 'error' }) })
  }
  const removeNow = ({ id, name }: { id: number; name: string }) => remove(id, {
    onSuccess: () => {
      expandFolder(id, false)
      toast({ message: `Deleted folder "${name}".` })
    },
    onError: error => toast({ message: `Could not delete the folder: ${error.message}`, type: 'error' }),
  })
  const deleteFolder = ({ id, name }: { id: number; name: string }) => {
    const count = transcripts?.filter(item => item.folder_id === id).length ?? 0
    if (count === 0) removeNow({ id, name })
    else setDeleting({ id, name, count })
  }
  const dialogs = (
    <>
      {newDialog.value && (
        <NewFolderModal
          key={newDialog.key}
          open={newDialog.open}
          moving={newDialog.value.length}
          isNameTaken={name => folderNameTaken(folders, name)}
          onCreate={async name => {
            const ids = newDialog.value!
            const what = movedText(ids)
            const made = await create({ name, transcriptIds: ids })
            setMaking(null)
            // What went into it stays in sight.
            if (ids.length > 0) expandFolder(made.id, true)
            if (ids.length > 0) toast({ message: `Moved ${what} to "${name}".` })
          }}
          onClose={() => setMaking(null)}
          onExited={newDialog.exited}
        />
      )}
      {deleteDialog.value && (
        <DeleteFolderDialog
          key={deleteDialog.key}
          name={deleteDialog.value.name}
          count={deleteDialog.value.count}
          open={deleteDialog.open}
          onDelete={() => {
            removeNow(deleteDialog.value!)
            setDeleting(null)
          }}
          onClose={() => setDeleting(null)}
          onExited={deleteDialog.exited}
        />
      )}
    </>
  )
  return { newFolder: setMaking, renameFolder, deleteFolder, dialogs }
}
