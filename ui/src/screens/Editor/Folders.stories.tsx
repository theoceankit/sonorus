import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { FolderOptions, type Folder } from '../../components/FolderOptions/FolderOptions'
import { IconButton } from '../../components/IconButton/IconButton'
import { MenuAction, MenuDivider, MenuSub } from '../../components/Menu/Menu'
import { NewFolderModal } from '../../components/NewFolderModal/NewFolderModal'
import { Sidebar, type SidebarFolder, type SidebarRecording, type SidebarSection } from '../../components/Sidebar/Sidebar'
import { toast } from '../../components/Toast/toast-store'
import { Tooltip } from '../../components/Tooltip/Tooltip'
import { TranscriptHeader } from '../../components/TranscriptHeader/TranscriptHeader'
import { placeIds, reorderIds } from '../../reorder'
import { DeleteFolderDialog } from './DeleteFolderDialog'
import styles from './Folders.stories.module.css'

// Folders on made-up data, to try the whole of them: nothing here reaches the API.
const meta: Meta = { title: 'Screens/Editor/Folders' }
export default meta

type Story = StoryObj

interface StoryRecording extends SidebarRecording {
  folderId: number | null
  pinned?: boolean
  thisWeek?: boolean
}

const recording = (id: number, title: string, folderId: number | null, extra: Partial<StoryRecording> = {}): StoryRecording => ({
  id,
  title,
  folderId,
  isNew: false,
  speakers: [{ id: 'anna', name: 'Anna Petrova', color: 5 }, { id: 'mark', name: 'Mark Ellis', color: 1 }],
  ...extra,
})

const RECORDINGS: StoryRecording[] = [
  recording(1, 'Weekly product sync', 3, { pinned: true }),
  recording(2, 'Interview: onboarding feedback', null, { thisWeek: true, isNew: true }),
  recording(3, 'Call with Mark', null, { thisWeek: true }),
  recording(4, 'Customer call, Acme', 1, { thisWeek: true, isNew: true }),
  recording(5, 'Design review', null, { thisWeek: true }),
  recording(6, 'Roadmap planning, Q4', 3),
  recording(7, 'Retro, November', 3),
  recording(8, 'Acme kick-off', 1),
  recording(9, 'Interview with Lena', null),
  recording(10, 'Budget for next year', null),
]
const FOLDERS: Folder[] = [{ id: 1, name: 'Acme' }, { id: 2, name: 'Hiring' }, { id: 3, name: 'Product team' }]

const byName = (a: Folder, b: Folder) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

function Prototype({ initialFolders }: { initialFolders: Folder[] }) {
  const [recordings, setRecordings] = useState(() => RECORDINGS.map(item => (initialFolders.some(folder => folder.id === item.folderId) ? item : { ...item, folderId: null })))
  const [folders, setFolders] = useState(initialFolders)
  const [currentId, setCurrentId] = useState(7)
  const [selectedIds, setSelectedIds] = useState<number[] | null>(null)
  const [unfolded, setUnfolded] = useState<number[]>([3])
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [renamingId, setRenamingId] = useState<number | null>(null)
  // The recordings that go into the folder being made; the window stays while it closes.
  const [making, setMaking] = useState<{ open: boolean; key: number; ids: number[] }>({ open: false, key: 0, ids: [] })
  const [deleting, setDeleting] = useState<{ open: boolean; folder: Folder; count: number } | null>(null)

  const sorted = [...folders].sort(byName)
  const nameTaken = (name: string, except?: number) => folders.some(folder => folder.id !== except && folder.name.toLowerCase() === name.toLowerCase())
  const move = (ids: number[], folderId: number | null, name = folders.find(folder => folder.id === folderId)?.name) => {
    setRecordings(current => current.map(item => (ids.includes(item.id) ? { ...item, folderId } : item)))
    // As the app does for a new folder and for the open recording: what moved stays in sight.
    if (folderId !== null && (ids.includes(currentId) || !folders.some(folder => folder.id === folderId))) setUnfolded(current => [...current.filter(id => id !== folderId), folderId])
    const what = ids.length === 1 ? `"${recordings.find(item => item.id === ids[0])!.title}"` : `${ids.length} recordings`
    toast({ message: name ? `Moved ${what} to "${name}".` : `Removed ${what} from the folder.` })
  }
  const newFolder = (ids: number[]) => setMaking(current => ({ open: true, key: current.key + 1, ids }))
  const remove = (folder: Folder) => {
    setRecordings(current => current.map(item => (item.folderId === folder.id ? { ...item, folderId: null } : item)))
    setFolders(current => current.filter(other => other.id !== folder.id))
    toast({ message: `Deleted folder "${folder.name}".` })
  }
  const askDelete = (folder: Folder) => {
    const count = recordings.filter(item => item.folderId === folder.id).length
    if (count === 0) remove(folder)
    else setDeleting({ open: true, folder, count })
  }

  const loose = recordings.filter(item => !item.pinned && item.folderId === null)
  const sections: SidebarSection[] = [
    { title: 'Pinned', reorderable: true, rows: recordings.filter(item => item.pinned) },
    {
      title: 'Folders',
      action: <Tooltip text="New folder"><IconButton size="xs" icon="add" label="New folder" onClick={() => newFolder([])} /></Tooltip>,
      rows: sorted.map((folder): SidebarFolder => ({
        kind: 'folder',
        ...folder,
        expanded: unfolded.includes(folder.id),
        rows: recordings.filter(item => !item.pinned && item.folderId === folder.id).map(item => ({ ...item, dateSection: item.thisWeek ? 'This week' : 'Earlier' })),
      })),
    },
    { title: 'This week', byDate: true, rows: loose.filter(item => item.thisWeek) },
    { title: 'Earlier', byDate: true, rows: loose.filter(item => !item.thisWeek) },
  ].filter(section => section.rows.length > 0)

  const folderItems = (ids: number[]) => {
    const inFolders = new Set(recordings.filter(item => ids.includes(item.id)).map(item => item.folderId))
    return (
      <FolderOptions
        folders={sorted}
        folderId={inFolders.size === 1 ? [...inFolders][0] : undefined}
        onSelect={folderId => move(ids, folderId)}
        onNewFolder={() => newFolder(ids)}
      />
    )
  }
  const open = recordings.find(item => item.id === currentId)!

  return (
    <div className={styles.window}>
      <Sidebar
        className={styles.sidebar}
        sections={sections}
        currentId={currentId}
        onOpen={id => {
          setCurrentId(id)
          setRecordings(current => current.map(item => (item.id === id ? { ...item, isNew: false } : item)))
        }}
        selectedIds={selectedIds ?? undefined}
        onSelectionChange={setSelectedIds}
        collapsed={collapsed}
        onCollapsedChange={(title, fold) => setCollapsed(current => (fold ? [...current, title] : current.filter(other => other !== title)))}
        rowMenu={targets => {
          const ids = targets.map(target => target.id)
          return (
            <>
              <MenuAction icon="edit" disabled={ids.length > 1}>Rename</MenuAction>
              <MenuAction icon="eye">{targets.some(target => target.isNew) ? 'Mark as read' : 'Mark as unread'}</MenuAction>
              <MenuAction icon="pin" onSelect={() => setRecordings(current => current.map(item => (ids.includes(item.id) ? { ...item, pinned: !item.pinned } : item)))}>
                {recordings.some(item => ids.includes(item.id) && !item.pinned) ? 'Pin' : 'Unpin'}
              </MenuAction>
              <MenuSub icon="folder" label="Move to folder">{folderItems(ids)}</MenuSub>
              <MenuDivider />
              <MenuAction icon="retry">Transcribe again</MenuAction>
              <MenuDivider />
              <MenuAction icon="link" disabled={ids.length !== 2}>Merge recordings</MenuAction>
              <MenuAction icon="delete">{ids.length > 1 ? `Delete ${ids.length} recordings` : 'Delete recording'}</MenuAction>
            </>
          )
        }}
        onMerge={() => toast({ message: 'Here the app asks whether to merge the two.' })}
        onMove={(id, targetId, place) => setRecordings(current => {
          const order = reorderIds(current.map(item => item.id), id, targetId, place)
          return order.map(other => current.find(item => item.id === other)!)
        })}
        onMoveToFolder={(ids, folderId, at) => {
          move(ids, folderId)
          if (at) setRecordings(current => placeIds(current.map(item => item.id), ids, at.targetId, at.place).map(id => current.find(item => item.id === id)!))
        }}
        onMoveOut={ids => move(ids, null)}
        onFolderExpandedChange={(id, expanded) => setUnfolded(current => (expanded ? [...current, id] : current.filter(other => other !== id)))}
        folderMenu={folder => (
          <>
            <MenuAction icon="edit" onSelect={() => setRenamingId(folder.id)}>Rename</MenuAction>
            <MenuDivider />
            <MenuAction icon="delete" onSelect={() => askDelete(folder)}>Delete folder</MenuAction>
          </>
        )}
        renamingFolderId={renamingId}
        onFolderRenameDone={(id, next) => {
          setRenamingId(null)
          const name = next?.trim()
          if (!name) return
          if (nameTaken(name, id)) return toast({ message: `There is already a folder named "${name}".`, type: 'error' })
          setFolders(current => current.map(folder => (folder.id === id ? { ...folder, name } : folder)))
        }}
      />
      <TranscriptHeader
        title={open.title}
        date="4 Oct 2026, 02:33"
        language="English"
        onRename={() => {}}
        onDelete={() => {}}
        onCopy={() => {}}
        pinned={open.pinned}
        onTogglePin={() => setRecordings(current => current.map(item => (item.id === currentId ? { ...item, pinned: !item.pinned } : item)))}
        folder={folders.find(folder => folder.id === open.folderId)?.name ?? null}
        folderMenu={folderItems([currentId])}
      />
      <NewFolderModal
        key={making.key}
        open={making.open}
        moving={making.ids.length}
        isNameTaken={name => nameTaken(name)}
        onCreate={name => {
          const id = Math.max(0, ...folders.map(folder => folder.id)) + 1
          setFolders(current => [...current, { id, name }])
          if (making.ids.length > 0) move(making.ids, id, name)
          setMaking(current => ({ ...current, open: false }))
        }}
        onClose={() => setMaking(current => ({ ...current, open: false }))}
      />
      {deleting && (
        <DeleteFolderDialog
          name={deleting.folder.name}
          count={deleting.count}
          open={deleting.open}
          onDelete={() => {
            remove(deleting.folder)
            setDeleting({ ...deleting, open: false })
          }}
          onClose={() => setDeleting({ ...deleting, open: false })}
          onExited={() => setDeleting(null)}
        />
      )}
    </div>
  )
}

// Everything works: right click a recording for Move to folder, or a folder for Rename and
// Delete; click the folder over the title; drag a recording, or several selected, onto a
// folder; the plus of Folders makes an empty one.
export const TryIt: Story = { render: () => <Prototype initialFolders={FOLDERS} /> }

// No folders yet: no such section; the first one is made from Move to folder or from
// No folder over the title.
export const BeforeTheFirstFolder: Story = { render: () => <Prototype initialFolders={[]} /> }

export const DeleteFolder: Story = {
  render: () => <DeleteFolderDialog name="Product team" count={3} open onDelete={() => {}} onClose={() => {}} />,
}
export const DeleteFolderWithOneRecording: Story = {
  render: () => <DeleteFolderDialog name="Acme" count={1} open onDelete={() => {}} onClose={() => {}} />,
}
