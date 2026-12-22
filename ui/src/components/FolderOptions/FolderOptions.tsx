import { useState } from 'react'
import { MenuAction, MenuDivider, MenuOption, MenuOptions } from '../Menu/Menu'
import { ScrollBar } from '../ScrollBar/ScrollBar'
import styles from './FolderOptions.module.css'

export interface Folder {
  id: number
  name: string
}

interface FolderOptionsProps {
  // In the order to show them.
  folders: readonly Folder[]
  // The folder the recordings are in, marked with a check; null for none, undefined
  // when they are in different ones.
  folderId?: number | null
  // The folder chosen, or null for Remove from folder.
  onSelect: (folderId: number | null) => void
  onNewFolder: () => void
}

// The items that put recordings into a folder, in any menu: the one over the title of
// a recording and Move to folder of a row's menu.
export function FolderOptions({ folders, folderId, onSelect, onNewFolder }: FolderOptionsProps) {
  const [area, setArea] = useState<HTMLElement | null>(null)
  return (
    <>
      {folders.length > 0 && (
        <>
          <div className={styles.listArea}>
            <div ref={setArea} className={styles.list}>
              <MenuOptions value={folderId == null ? '' : String(folderId)} onValueChange={value => onSelect(Number(value))}>
                {folders.map(folder => <MenuOption key={folder.id} value={String(folder.id)} icon="folder">{folder.name}</MenuOption>)}
              </MenuOptions>
            </div>
            <ScrollBar area={area} />
          </div>
          <MenuDivider />
        </>
      )}
      <MenuAction icon="add" onSelect={onNewFolder}>New folder</MenuAction>
      {folderId !== null && <MenuAction icon="close" onSelect={() => onSelect(null)}>Remove from folder</MenuAction>}
    </>
  )
}
