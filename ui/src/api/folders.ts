import type { Folder, TranscriptListItem } from './types'

// The folders as the backend keeps them: a recording is in one or in none (folder_id
// null, or left out), and names are unique whatever their case.

// By name, as people read them: case and accents aside, 2 before 10.
export function sortFolders(folders: readonly Folder[]): Folder[] {
  return [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || a.id - b.id)
}

const nameKey = (name: string) => name.trim().normalize('NFC').toLowerCase()

// Whether another folder has the name; except is the one being renamed.
export function folderNameTaken(folders: readonly Folder[], name: string, except?: number): boolean {
  return folders.some(folder => folder.id !== except && nameKey(folder.name) === nameKey(name))
}

// The list after the recordings went into the folder, or out of theirs (null).
export function withFolder(items: readonly TranscriptListItem[], ids: readonly number[], folderId: number | null): TranscriptListItem[] {
  return items.map(item => (ids.includes(item.id) ? { ...item, folder_id: folderId } : item))
}

// The name of the folder of each recording that is in one, by the recording's id.
export function folderNames(items: readonly TranscriptListItem[], folders: readonly Folder[]): Map<number, string> {
  const names = new Map(folders.map(folder => [folder.id, folder.name]))
  return new Map(items.flatMap(item => {
    const name = item.folder_id == null ? undefined : names.get(item.folder_id)
    return name === undefined ? [] : [[item.id, name] as const]
  }))
}
