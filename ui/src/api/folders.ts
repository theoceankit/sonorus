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

// The recordings of a folder in the order to show them: those the user has not placed
// there first, as the list has them, then the others by their place.
export function inFolder(items: readonly TranscriptListItem[], folderId: number): TranscriptListItem[] {
  const inside = items.filter(item => item.folder_id === folderId)
  const placed = inside.filter(item => item.folder_position != null).sort((a, b) => a.folder_position! - b.folder_position!)
  return [...inside.filter(item => item.folder_position == null), ...placed]
}

// The list with the recordings of a folder in the order given, top first.
export function withFolderOrder(items: readonly TranscriptListItem[], ids: readonly number[]): TranscriptListItem[] {
  return items.map(item => (ids.includes(item.id) ? { ...item, folder_position: ids.indexOf(item.id) } : item))
}

// The list after the recordings went into the folder, or out of theirs (null). One there
// already keeps its place; the others have none yet.
export function withFolder(items: readonly TranscriptListItem[], ids: readonly number[], folderId: number | null): TranscriptListItem[] {
  return items.map(item => (ids.includes(item.id) && item.folder_id !== folderId ? { ...item, folder_id: folderId, folder_position: null } : item))
}

// The name of the folder of each recording that is in one, by the recording's id.
export function folderNames(items: readonly TranscriptListItem[], folders: readonly Folder[]): Map<number, string> {
  const names = new Map(folders.map(folder => [folder.id, folder.name]))
  return new Map(items.flatMap(item => {
    const name = item.folder_id == null ? undefined : names.get(item.folder_id)
    return name === undefined ? [] : [[item.id, name] as const]
  }))
}
